import { syntaxTree } from '@codemirror/language'
import {
  StateEffect,
  StateField,
  type ChangeSet,
  type EditorState,
  type Extension,
  type Text,
} from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { highlightTree } from '@lezer/highlight'
import { settings } from '@/lib/settings'
import { CONTENT_PADDING_X } from './documentWidth'
import { reaching, type Stretch } from './findScan'
import { tokenClasses as highlighter } from './highlight'
import { frontmatterEnd } from './livePreview/frontmatter'
import { MatchFollow } from './matchFollow'
import { searchHitsOf } from './matchTicks'
import {
  layoutMinimap,
  inkedRuns,
  markRuns,
  minimapSize,
  minimapStrokeHeight,
  positionForShade,
  rowRuns,
  type MinimapRow,
  type MinimapSize,
  type Span,
} from './minimapModel'
import { pictureColumn, picturesNeedColumn } from './livePreview/blocks/field'
import { closedFolds } from './livePreview/folds/field'
import { closedSectionFolds } from './sectionFold'
import { footnoteListHeight, footnotesHidden } from './livePreview/footnoteList'
import {
  blocksIn,
  blocksKnownTo,
  foldHeights,
  footnoteHeights,
  frontmatterIn,
} from './minimapBlocks'
import { PageHeights } from './minimapHeights'
import { forgetPageStyles, letterWidth, pageMetrics } from './minimapMetrics'
import { draggedPlace, pinOf, pressedPlace, shadeOf } from './minimapPage'
import { handOverSizes, onThumbnail } from './minimapPictures'
import { linePosition, watchPointer, type Drawn } from './minimapPointer'
import { drawsPreview, paintPage, readPage, type PageRead } from './minimapPreview'
import {
  hasSourceHighlight,
  isColoredSource,
  plainSourceTokenClasses,
  sourceTokenClasses,
} from './sourceHighlight'

/**
 * The minimap, as in VS Code (`editor.minimap`, on by default): the file's text as small blocks at
 * the right of the editor, left of the scrollbar, colored by syntax where the file is parsed.
 * Unlike VS Code, a text that would fit its pane without scrolling has none, and has its room.
 *
 * It also marks the selection behind the text, and over it the Find bar's matches and the folder
 * search's hits; a row with a mark is tinted from side to side, so a short one is seen.
 *
 * In a live preview tab it is a picture of the page instead (`minimapPreview.ts`): the same marks,
 * shade and pointer over what the page shows, tables and pictures included.
 *
 * It is a canvas painted from the document's text, since only the lines near the view are in the
 * page. It lies beside the scroller, over room the scroller keeps free at its end, so wrapped text
 * never goes under it and a long unwrapped line can be scrolled clear of it. `minimapModel.ts` says
 * what to draw. The colors are theme tokens, read from the page and read again when the theme on
 * the root changes. One drawing per frame at most: every cause asks for the same measure.
 */

const views = new Set<EditorView>()

/** The minimap that holds the room in each view's scroller. */
const owners = new WeakMap<EditorView, object>()

/** The most letters between two rows that one pass over the syntax tree still covers. */
const GAP_MAX = 500

/** How strongly a row with a mark is tinted across its width. */
const BAND = 0.35

/**
 * How strongly the page itself is drawn: its text, headings, code, rules, pictures and logos. The
 * minimap is there to show where you are and what is where, so it stays a soft shape beside the
 * text; the marks that say where something is (a match, the selection) are not part of it.
 */
const MARK_ALPHA = 0.6

/** The shapes the minimap has made from an SVG path, so a path is parsed once and not on every paint. */
const shapes = new Map<string, Path2D>()

function shapeOf(path: string): Path2D {
  let shape = shapes.get(path)
  if (shape === undefined) {
    shape = new Path2D(path)
    shapes.set(path, shape)
  }
  return shape
}

/** The theme tokens of the marks: the editor's own for a selection and for a match. */
const SELECTION = 'selection'
const FOUND = 'find-match-active'

/**
 * The token selected letters are drawn in, when the theme sets it: the root then carries the
 * attribute, as the editor's own rule for selected text reads it.
 */
const SELECTED_TEXT = 'selection-foreground'
const selectedTextOf = (view: EditorView): string | undefined =>
  view.dom.ownerDocument.documentElement.hasAttribute(`data-${SELECTED_TEXT}`)
    ? SELECTED_TEXT
    : undefined
const inkOver = (ink: string | undefined): { ink?: string } => (ink === undefined ? {} : { ink })

/** Is this token the page's own, so it is drawn quietly, and not a mark that has to stand out. */
const isPage = (token: string): boolean => token !== SELECTION && token !== FOUND

const selects = (state: EditorState): boolean => state.selection.ranges.some((r) => !r.empty)

/** What finds the stretches of a list, given in any order, that reach into a part of the text. */
function finder(list: readonly Stretch[]): (from: number, to: number) => Stretch[] {
  const sorted = [...list].sort((a, b) => a.from - b.from)
  const starts = sorted.map((s) => s.from)
  const ends = sorted.map((s) => s.to)
  return (from, to) => reaching(starts, ends, from, to)
}

/** Says the setting changed. */
const refresh = StateEffect.define<null>()

/** What a measure reads while the pane is changing size: only where the box goes. */
interface Resizing {
  readonly resizing: true
  readonly right: number
  readonly bottom: number
}

interface Measured {
  readonly resizing?: false
  /** The size of the pane it was read at, `width x height`. */
  readonly pane: string
  /** Null when there is no minimap: it is off, or the pane is too narrow. */
  readonly size: MinimapSize | null
  readonly right: number
  readonly bottom: number
  readonly height: number
  /** The height of all of the text at the full width of the pane. */
  readonly content: number
  readonly ratio: number
  readonly top: number
  readonly end: number
  /** What the canvas shows of a live preview page, or null where it draws the text. */
  readonly page: PageRead | null
}

/**
 * The height of all of the text as it would be with no minimap, which says whether it is to have
 * one. A height that does not hang on whether the minimap is there cannot take it away and bring it
 * back in turns, as a picture shrinking with a narrower column would. Where the minimap's room is
 * held, the page is laid out once without it and put back before anything is painted; a text over
 * two panes tall scrolls either way and is spared that.
 */
function heightAtFullWidth(scroller: HTMLElement): number {
  const { paddingInlineEnd, scrollbarGutter } = scroller.style
  const beside = scroller.scrollHeight
  if (paddingInlineEnd === '' || beside > 2 * scroller.clientHeight) return beside
  const { scrollTop, scrollLeft } = scroller
  scroller.style.paddingInlineEnd = ''
  scroller.style.scrollbarGutter = ''
  const full = scroller.scrollHeight
  scroller.style.paddingInlineEnd = paddingInlineEnd
  scroller.style.scrollbarGutter = scrollbarGutter
  // With less to scroll, the page pulls the scroll place back, down or across.
  if (scroller.scrollTop !== scrollTop) scroller.scrollTop = scrollTop
  if (scroller.scrollLeft !== scrollLeft) scroller.scrollLeft = scrollLeft
  return full
}

/** The size the minimap has in this view as it is now, or null for none. */
function sizeIn(view: EditorView): MinimapSize | null {
  if (!settings.editor.minimap) return null
  const letter = drawsPreview(view.state) ? letterWidth(view) : view.defaultCharacterWidth
  return minimapSize(view.dom.clientWidth, letter, pixelRatio())
}

/** The last heights of each text, for when its tab is shown again: a long one takes a while to read. */
const shownBefore = new WeakMap<Text, PageHeights>()

/**
 * The edits since a text whose heights are known. A tab that is not shown takes the edits made to
 * its document in another pane, and only the lines they touch are to be read when it is shown.
 */
const sinceShown = StateField.define<{ readonly base: Text; readonly changes: ChangeSet } | null>({
  create: () => null,
  update(since, tr) {
    if (!tr.docChanged) return since
    const base = tr.startState.doc
    if (shownBefore.has(base)) return { base, changes: tr.changes }
    return since === null ? null : { base: since.base, changes: since.changes.compose(tr.changes) }
  },
})

/** The heights `state`'s text had when it was last shown with these metrics, brought up to date. */
function heightsBefore(state: EditorState, key: string): PageHeights | null {
  const same = shownBefore.get(state.doc)
  if (same?.metrics.key === key) return same
  const since = state.field(sinceShown, false) ?? null
  const before = since === null ? undefined : shownBefore.get(since.base)
  if (since === null || before?.metrics.key !== key) return null
  return before.edited(since.base, since.changes, state.doc).heights
}

/** A text of more letters than this keeps its heights while its width is changing. */
const SLOW_LENGTH = 1_000_000
/** How long the width has to have stayed the same then, in ms. */
const REFLOW_MS = 150
/**
 * How long a pane has to have kept its size before the minimap is drawn for it again, in ms. The
 * first change after a still spell (a maximize, the start of a drag) is drawn at once; while the
 * size keeps changing, the old drawing stays and only the box follows (issue #21).
 */
const RESIZE_MS = 150

/** The size of the pane, which the minimap waits on while it changes. */
const paneOf = (view: EditorView): string =>
  `${String(view.dom.clientWidth)}x${String(view.scrollDOM.clientHeight)}`

/** How long picture sizes are gathered before the editor is told of them, in ms. */
const SIZES_MS = 50
/** How long the page has to have been still before they are told, in ms (ISC-72). */
export const SIZES_STILL_MS = 200

/** The fonts of the page, where the platform tells of them. */
const fontsOf = (view: EditorView): FontFaceSet | undefined =>
  (view.dom.ownerDocument as { fonts?: FontFaceSet }).fonts

const pixelRatio = (): number => window.devicePixelRatio || 1

/** Gives the room the minimap took back to the text. */
function giveRoomBack(view: EditorView): void {
  view.scrollDOM.style.paddingInlineEnd = ''
  view.scrollDOM.style.scrollbarGutter = ''
}

/**
 * The colored stretches under the rows, as positions in the document, in order. Rows that lie close
 * share one pass over the tree; a long line cut short is not walked through to its end.
 */
function spansUnder(
  tree: ReturnType<typeof syntaxTree>,
  rows: readonly MinimapRow[],
  mode: 'colored' | 'plainMarkdown' | 'code',
  fmEnd: number | null,
): Span[] {
  const activeHighlighter =
    mode === 'colored'
      ? [highlighter, sourceTokenClasses]
      : mode === 'plainMarkdown'
        ? plainSourceTokenClasses
        : highlighter
  const spans: Span[] = []
  let from = 0
  let to = -1
  const pass = (): void => {
    if (to <= from) return
    const treeStart = mode === 'colored' && fmEnd !== null ? Math.max(from, fmEnd) : from
    if (treeStart > from) {
      spans.push({ from, to: Math.min(to, treeStart), token: 'source-marker' })
    }
    if (to <= treeStart || tree.length <= treeStart) return
    highlightTree(
      tree,
      activeHighlighter,
      (start, end, classes) => {
        const token = classes.slice(classes.lastIndexOf(' ') + 1)
        spans.push({ from: start, to: end, token })
      },
      treeStart,
      to,
    )
  }
  for (const row of rows) {
    if (to < 0 || row.from - to > GAP_MAX) {
      pass()
      from = row.from
    }
    to = row.to
  }
  pass()
  return spans
}

class Minimap {
  private readonly view: EditorView
  private box: HTMLElement | null = null
  private canvas: HTMLCanvasElement | null = null
  /** The part of the file on screen, seen while the pointer is on the minimap. */
  private shade: HTMLElement | null = null
  /** An element no one sees, which turns a token into the color the page gives it. */
  private probe: HTMLElement | null = null
  private readonly colors = new Map<string, string>()
  private wrapped = settings.editor.wordWrap
  private themes: MutationObserver | null = null
  /** The Find bar's matches, followed while there is a minimap to mark them on. */
  private matches: MatchFollow | null = null
  private gone = false
  /** Stops watching the editor for the shade. */
  private unwatch: (() => void) | null = null
  /** Stops waiting for thumbnails. */
  private unhear: (() => void) | null = null
  /** The wait before the editor is told of picture sizes, so that those arriving go together. */
  private telling: number | undefined
  /** When the page last scrolled, by `performance.now`. */
  private scrolled = Number.NEGATIVE_INFINITY
  /** The column of the page sizes were last told for from here, null before a page is drawn. */
  private told: number | null = null
  /** The heights of the lines of a preview page, null where there is none. They outlast a scroll. */
  private heights: PageHeights | null = null
  /** Where blocks may still turn up, as the parser had not come so far when the heights were taken. */
  private late: { from: number; to: number } | null = null
  /** The metrics a long text waits for before its heights are worked out anew, and the wait. */
  private awaited: string | null = null
  private reflowing: number | undefined
  /** True while the editor has not been told of sizes learned here, or of a new column. */
  private owing = false
  /** The size of the pane at the last drawing, null before one. */
  private pane: string | null = null
  /** The last size of the pane seen, drawn or not, and when it was first seen (`performance.now`). */
  private seen: string | null = null
  private seenAt = Number.NEGATIVE_INFINITY
  /** A size that has held for `RESIZE_MS`, which is drawn whatever asks for the drawing. */
  private held: string | null = null
  /** The wait for the pane to keep its size. */
  private resizing: number | undefined
  /** What the last drawing showed, for what points at the minimap. */
  drawn: Drawn | null = null
  /** The room the minimap takes at the right of the scroller, in CSS pixels; 0 for none. */
  width = 0
  /** True while there is none because the text fits its pane. */
  fitted = false
  private readonly onScroll = (): void => {
    this.scrolled = performance.now()
    this.measure()
  }

  private readonly onFonts = (): void => {
    forgetPageStyles()
    this.measure()
  }

  constructor(view: EditorView) {
    this.view = view
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true })
    // A theme is put on the root element: its name, its class and the colors a theme file sets.
    this.themes = new MutationObserver(() => {
      this.colors.clear()
      forgetPageStyles()
      this.measure()
    })
    this.themes.observe(view.dom.ownerDocument.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class', 'style', `data-${SELECTED_TEXT}`],
    })
    fontsOf(view)?.addEventListener('loadingdone', this.onFonts)
    views.add(view)
    owners.set(view, this)
    this.measure()
  }

  update(update: ViewUpdate): void {
    const wrapped = settings.editor.wordWrap
    const queried = this.matches?.update(update) ?? false
    const preview = drawsPreview(update.state)
    const changed =
      queried ||
      preview !== drawsPreview(update.startState) ||
      isColoredSource(update.state) !== isColoredSource(update.startState) ||
      hasSourceHighlight(update.state) !== hasSourceHighlight(update.startState) ||
      // A caret that only moves leaves no mark, so only a selection asks for a drawing; but on a
      // preview page it hides and shows syntax.
      (update.selectionSet && (preview || selects(update.state) || selects(update.startState))) ||
      searchHitsOf(update.state) !== searchHitsOf(update.startState) ||
      update.docChanged ||
      update.geometryChanged ||
      update.viewportChanged ||
      update.heightChanged ||
      closedSectionFolds(update.state) !== closedSectionFolds(update.startState) ||
      wrapped !== this.wrapped ||
      syntaxTree(update.state) !== syntaxTree(update.startState) ||
      update.transactions.some((tr) => tr.effects.some((effect) => effect.is(refresh)))
    this.wrapped = wrapped
    this.follow(update)
    // A changed setting is drawn at once, at whatever size.
    const refreshed = update.transactions.some((tr) => tr.effects.some((e) => e.is(refresh)))
    if (changed) this.measure(refreshed)
  }

  /** What `shownHeights` gave last, and what it made that of. */
  private shown: {
    of: PageHeights
    folds: ReturnType<typeof closedFolds>
    sectionFolds: ReturnType<typeof closedSectionFolds>
    footnotes: ReturnType<typeof footnotesHidden>
    /** The height of the list of footnotes. */
    list: number
    heights: PageHeights
  } | null = null

  /** Keeps the heights in step with an edit, reading again only the lines around it. */
  private follow(update: ViewUpdate): void {
    const { state } = update
    if (this.heights === null) return
    if (!drawsPreview(state)) {
      this.heights = null
      return
    }
    if (update.docChanged) {
      const { heights, first, last } = this.heights.edited(
        update.startState.doc,
        update.changes,
        state.doc,
      )
      const from = state.doc.line(first).from
      const to = last < first ? from : state.doc.line(last).to
      this.heights = heights.withBlocks(blocksIn(state, this.view.contentDOM.clientWidth, from, to))
      const known = blocksKnownTo(state)
      const late = this.late
      this.late =
        late === null
          ? null
          : { from: update.changes.mapPos(late.from), to: update.changes.mapPos(late.to) }
      if (known < to) {
        this.late = {
          from: Math.min(from, this.late?.from ?? from),
          to: Math.max(to, this.late?.to ?? to),
        }
      }
    }
    this.heights = this.heights.withBlocks(frontmatterIn(state, this.heights.metrics.line))
    if (update.docChanged) shownBefore.set(state.doc, this.heights)
    if (this.late !== null && blocksKnownTo(state) > this.late.from) this.settle()
  }

  /**
   * The heights of the page as it is now. They are worked out when the tab is shown, and again only
   * when its width, its fonts or what it draws have changed, never for what a scroll brings.
   */
  private heightsIn(view: EditorView): PageHeights {
    const metrics = pageMetrics(view)
    const { state } = view
    if (this.heights?.metrics.key === metrics.key) return this.heights
    if (this.heights !== null && state.doc.length > SLOW_LENGTH) {
      // While a pane is being resized a long text keeps the heights it has.
      this.reflow(metrics.key)
      return this.heights
    }
    const known = blocksKnownTo(state)
    this.late = known < state.doc.length ? { from: known, to: state.doc.length } : null
    const text = heightsBefore(state, metrics.key) ?? PageHeights.of(state.doc, metrics)
    this.heights = text
      .withBlocks(blocksIn(state, view.contentDOM.clientWidth, 0, state.doc.length))
      .withBlocks(frontmatterIn(state, metrics.line))
    shownBefore.set(state.doc, this.heights)
    return this.heights
  }

  /**
   * The heights with the lines of closed folds gone, and in reading view those of the footnotes, whose
   * list stands at the end. They lie over the others and are not kept in
   * them, so a fold that opens has the heights of its lines at once.
   */
  private shownHeights(view: EditorView): PageHeights {
    const of = this.heightsIn(view)
    const folds = closedFolds(view.state)
    const sectionFolds = closedSectionFolds(view.state)
    const footnotes = footnotesHidden(view.state)
    const list = footnoteListHeight(view)
    if (
      this.shown?.of !== of ||
      this.shown.folds !== folds ||
      this.shown.sectionFolds !== sectionFolds ||
      this.shown.footnotes !== footnotes ||
      this.shown.list !== list
    ) {
      const open = of.withBlocks(foldHeights(view.state))
      const heights = open.withBlocks(
        footnoteHeights(view.state, list, (line) => open.topOf(line) - open.topOf(line - 1)),
      )
      this.shown = { of, folds, sectionFolds, footnotes, list, heights }
    }
    return this.shown.heights
  }

  /** Works the heights out anew once the page has kept the metrics `key` for a moment. */
  private reflow(key: string): void {
    if (this.awaited === key) return
    this.awaited = key
    window.clearTimeout(this.reflowing)
    this.reflowing = window.setTimeout(() => {
      this.awaited = null
      this.heights = null
      if (!this.gone) this.measure()
    }, REFLOW_MS)
  }

  destroy(): void {
    this.gone = true
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
    this.themes?.disconnect()
    fontsOf(this.view)?.removeEventListener('loadingdone', this.onFonts)
    this.take()
    views.delete(this.view)
    if (owners.get(this.view) !== this) return
    owners.delete(this.view)
    // A tab switch makes the next minimap at once. The room stays for it, so no line wraps twice.
    queueMicrotask(() => {
      if (!owners.has(this.view)) giveRoomBack(this.view)
    })
  }

  /**
   * Whether the drawing waits for the pane to keep its size, `pane` being the size now. Only a new
   * size starts the wait over: a scroll or an edit while it runs does not put the drawing off.
   */
  private waitsForSize(pane: string): boolean {
    if (this.box === null || this.pane === null || pane === this.pane || pane === this.held) {
      return false
    }
    if (pane === this.seen) return true
    const at = performance.now()
    const still = at - this.seenAt > RESIZE_MS
    this.seen = pane
    this.seenAt = at
    if (still) return false
    window.clearTimeout(this.resizing)
    this.resizing = window.setTimeout(() => {
      this.resizing = undefined
      this.held = this.seen
      if (!this.gone) this.measure()
    }, RESIZE_MS)
    return true
  }

  /**
   * Reads the page and draws the minimap. While the pane is changing size only the box is placed,
   * and the drawing waits for the size to hold, unless `now`.
   */
  private measure(now = false): void {
    this.view.requestMeasure<Measured | Resizing>({
      key: this,
      read: (view) => {
        const scroller = view.scrollDOM
        const pane = paneOf(view)
        if (!now && this.waitsForSize(pane)) {
          return {
            resizing: true,
            right: scroller.offsetWidth - scroller.clientWidth,
            bottom: scroller.offsetHeight - scroller.clientHeight,
          }
        }
        const above = scroller.scrollTop - view.documentPadding.top
        // Read first: the minimap's width hangs on the page's letters.
        const heights = drawsPreview(view.state) ? this.shownHeights(view) : null
        const size = sizeIn(view)
        const ratio = pixelRatio()
        const height = scroller.clientHeight
        const page =
          size !== null && height > 0 && heights !== null
            ? readPage(view, (size.columns * size.unit) / ratio, height, heights)
            : null
        return {
          pane,
          size,
          right: scroller.offsetWidth - scroller.clientWidth,
          bottom: scroller.offsetHeight - height,
          height,
          content: heightAtFullWidth(scroller),
          ratio,
          // A page is placed by its heights; the text is placed by its lines.
          top: page === null ? linePosition(view, above) : 0,
          end: page === null ? linePosition(view, above + height) : 0,
          page,
        }
      },
      write: (measured) => {
        // A measure asked for before the pane's state was swapped still runs after it.
        if (this.gone) return
        if (measured.resizing === true) this.place(measured)
        else this.draw(measured)
      },
    })
  }

  /** Takes the minimap off the page. */
  private take(): void {
    this.matches?.destroy()
    this.matches = null
    this.unwatch?.()
    this.unwatch = null
    this.unhear?.()
    this.unhear = null
    window.clearTimeout(this.telling)
    window.clearTimeout(this.reflowing)
    window.clearTimeout(this.resizing)
    this.resizing = undefined
    this.pane = null
    this.seen = null
    this.seenAt = Number.NEGATIVE_INFINITY
    this.held = null
    this.awaited = null
    this.telling = undefined
    this.box?.remove()
    this.box = null
    this.canvas = null
    this.probe = null
    this.shade = null
    this.drawn = null
    this.width = 0
  }

  private add(): { box: HTMLElement; canvas: HTMLCanvasElement } {
    if (this.box !== null && this.canvas !== null) return { box: this.box, canvas: this.canvas }
    const box = document.createElement('div')
    box.className = 'cm-md-minimap'
    box.dataset.minimap = ''
    box.setAttribute('aria-hidden', 'true')
    const canvas = document.createElement('canvas')
    const shade = document.createElement('div')
    shade.className = 'cm-md-minimap-shade'
    shade.dataset.minimapShade = ''
    const probe = document.createElement('span')
    box.append(canvas, shade, probe)
    this.unwatch = watchPointer(box, this.view, () => this.drawn)
    this.view.dom.append(box)
    this.box = box
    this.canvas = canvas
    this.probe = probe
    this.shade = shade
    this.colors.clear()
    this.matches = new MatchFollow(this.view, () => {
      this.measure()
    })
    this.unhear = onThumbnail((learned) => {
      this.measure()
      if (learned) this.owing = true
      this.settle()
    })
    return { box, canvas }
  }

  /** Keeps the box in its corner while the pane changes size, with the drawing it has. */
  private place(measured: Resizing): void {
    if (this.box === null) return
    this.box.style.right = `${String(measured.right)}px`
    this.box.style.bottom = `${String(measured.bottom)}px`
  }

  private draw(measured: Measured): void {
    const { size, ratio } = measured
    if (size === null || measured.height <= 0) {
      this.fitted = false
      this.take()
      giveRoomBack(this.view)
      return
    }
    // A pixel over is what rounding leaves.
    this.fitted = measured.content <= measured.height + 1
    if (this.fitted) {
      this.take()
      giveRoomBack(this.view)
      return
    }
    const { box, canvas } = this.add()
    this.pane = measured.pane
    const roomMade = this.width !== size.width
    this.width = size.width
    box.style.width = `${String(size.width)}px`
    box.style.right = `${String(measured.right)}px`
    box.style.bottom = `${String(measured.bottom)}px`
    const scroller = this.view.scrollDOM.style
    scroller.paddingInlineEnd = `calc(${CONTENT_PADDING_X} + ${String(size.width)}px)`
    // The scrollbar's room stays when a file is too short to scroll, so nothing shifts and the
    // marks along the scrollbar are not under the minimap.
    scroller.scrollbarGutter = 'stable'
    // A page was read before the room was there, and with word wrap off its width hangs on it.
    if (roomMade && measured.page !== null) this.measure()

    const across = size.columns * size.unit
    const down = Math.max(0, Math.round(measured.height * ratio))
    // Setting a size clears the canvas, so it is only done when the size changes.
    if (canvas.width !== across) canvas.width = across
    if (canvas.height !== down) canvas.height = down
    canvas.style.width = `${String(across / ratio)}px`
    canvas.style.height = `${String(down / ratio)}px`

    const state = this.view.state
    box.dataset.minimapKind = measured.page === null ? 'text' : 'page'
    if (measured.page !== null) {
      this.drawPage(measured.page, canvas, ratio)
      // At the first drawing of a page, and when the column changes with word wrap on: with it
      // off the column follows the longest line, which typing changes.
      const { column } = measured.page
      if (this.told === null || (this.view.lineWrapping && this.told !== column)) {
        this.told = column
        this.owing = true
        this.settle()
      }
      return
    }
    this.told = null
    const rowHeight = size.unit * 2
    const asked = {
      top: measured.top,
      bottom: measured.end,
      columns: size.columns,
      wrap: settings.editor.wordWrap,
      capacity: Math.floor(down / rowHeight),
    }
    const layout = layoutMinimap(state.doc, asked)
    const row = rowHeight / ratio
    const shade = { top: layout.shownFrom * row, height: layout.shownRows * row }
    this.show({
      shade,
      press: (at) => {
        const under = layout.rows[Math.min(layout.rows.length - 1, Math.floor(at / row))]
        return under === undefined ? null : { show: under.from }
      },
      drag: (top) => {
        const place = positionForShade(this.view.state.doc, asked, layout, top / row)
        return place === 'end' ? 'end' : { place, below: 0 }
      },
    })
    const context = canvas.getContext('2d')
    if (context === null) return
    context.clearRect(0, 0, across, down)
    const tree = syntaxTree(state)
    // A block is a little shorter than its row, so lines stay apart.
    const block = minimapStrokeHeight(size.unit)
    let color = ''
    const paint = (token: string, x: number, y: number, width: number, height: number): void => {
      const wanted = this.inkOf(token)
      if (wanted !== color) {
        context.fillStyle = wanted
        color = wanted
      }
      // A tint sets its own strength before it paints, and its token is never the page's.
      if (isPage(token)) context.globalAlpha = MARK_ALPHA
      context.fillRect(x, y, width, height)
      if (isPage(token)) context.globalAlpha = 1
    }
    const colored = isColoredSource(state)
    const mode = colored ? 'colored' : hasSourceHighlight(state) ? 'plainMarkdown' : 'code'
    const fmEnd = colored ? frontmatterEnd(state.doc) : null
    const spans = spansUnder(tree, layout.rows, mode, fmEnd)
    let next = 0
    const selected = finder(state.selection.ranges.filter((range) => !range.empty))
    const selectedText = selectedTextOf(this.view)
    const hits = finder(searchHitsOf(state))
    /** The matched columns, painted when the text is, to lie over it. */
    const found: { x: number; y: number; width: number }[] = []
    layout.rows.forEach((row, at) => {
      const y = at * rowHeight
      const line = state.doc.line(row.line)
      const text = state.doc.sliceString(row.from, row.to)
      // The row that stands for the end of its line has its break, and, cut short, the rest of it.
      const past = asked.wrap && row.to < line.to ? row.to : line.to + 1
      /** The marks that reach into the row, as offsets into its text; the row is tinted for them. */
      const tinted = (token: string, marks: readonly Stretch[]): Stretch[] => {
        const here = marks.filter((m) => m.to > row.from && m.from < past)
        if (here.length === 0) return []
        context.globalAlpha = BAND
        paint(token, 0, y, across, rowHeight)
        context.globalAlpha = 1
        return here.map((m) => ({ from: m.from - row.from, to: Math.min(m.to, past) - row.from }))
      }
      // The selection is drawn where its letters are, as the editor draws it; the row is tinted only
      // when none of them is in sight, as past the width with wrapping off.
      const selection = selected(row.from, past).map((m) => ({
        from: m.from - row.from,
        to: Math.min(m.to, past) - row.from,
      }))
      const selectedRuns = markRuns(text, selection, size.columns)
      if (selection.length > 0 && selectedRuns.length === 0) {
        context.globalAlpha = BAND
        paint(SELECTION, 0, y, across, rowHeight)
        context.globalAlpha = 1
      }
      for (const run of selectedRuns) {
        paint(SELECTION, run.column * size.unit, y, run.length * size.unit, rowHeight)
      }
      const matched = tinted(FOUND, [
        ...(this.matches?.within(row.from, past) ?? []),
        ...hits(row.from, past),
      ])
      for (const run of markRuns(text, matched, size.columns)) {
        found.push({ x: run.column * size.unit, y, width: run.length * size.unit })
      }
      if (row.to <= row.from) return
      while ((spans[next]?.to ?? Infinity) <= row.from) next++
      const within: Span[] = []
      for (let i = next; (spans[i]?.from ?? Infinity) < row.to; i++) {
        const span = spans[i]
        if (span === undefined) break
        within.push({ from: span.from - row.from, to: span.to - row.from, token: span.token })
      }
      const runs = rowRuns(text, within, size.columns)
      const inked = selectedText === undefined ? runs : inkedRuns(runs, selectedRuns, selectedText)
      for (const run of inked) {
        paint(run.token ?? 'foreground', run.column * size.unit, y, run.length * size.unit, block)
      }
    })
    for (const mark of found) paint(FOUND, mark.x, mark.y, mark.width, rowHeight)
  }

  /**
   * Takes in what was learned of heights, once the page is still: changed in the middle of a scroll
   * they moved the text, and the minimap. In a task of its own, as a drawing may not change the
   * state.
   */
  private settle(wait: number = SIZES_MS): void {
    if (this.telling !== undefined) return
    this.telling = window.setTimeout(() => {
      this.telling = undefined
      if (this.gone || !drawsPreview(this.view.state)) return
      const still = performance.now() - this.scrolled
      if (still < SIZES_STILL_MS) {
        this.settle(SIZES_STILL_MS - still)
        return
      }
      if (this.owing) this.tellSizes()
      this.takeHeights()
    }, wait)
  }

  /** Gives pictures, and blocks the parser has come to since, the heights known now. */
  private takeHeights(): void {
    if (this.heights === null) return
    const { state, contentDOM } = this.view
    const column = contentDOM.clientWidth
    const before = this.heights
    let heights = before.withBlocks(blocksIn(state, column, 0, state.doc.length, true))
    if (this.late !== null) {
      const { from, to } = this.late
      const known = Math.min(to, blocksKnownTo(state))
      if (known > from) {
        heights = heights.withBlocks(blocksIn(state, column, from, known))
        this.late = known < to ? { from: known, to } : null
      }
    }
    if (heights === before) return
    this.heights = heights
    this.measure()
  }

  /**
   * Has the editor guess the heights of the pictures it has not drawn from the sizes known now
   * and the column as it is. The scroll position is held through the change.
   */
  private tellSizes(): void {
    this.owing = false
    handOverSizes()
    const { contentDOM, viewport } = this.view
    const told = { column: contentDOM.clientWidth, drawn: viewport }
    if (!picturesNeedColumn(this.view.state, told)) return
    this.view.dispatch({ effects: [pictureColumn.of(told), this.view.scrollSnapshot()] })
  }

  /** Puts the shade where the drawing has the screen, and keeps the drawing for the pointer. */
  private show(drawn: Drawn): void {
    this.drawn = drawn
    if (this.shade === null) return
    this.shade.style.top = `${String(drawn.shade.top)}px`
    this.shade.style.height = `${String(drawn.shade.height)}px`
  }

  private drawPage(page: PageRead, canvas: HTMLCanvasElement, ratio: number): void {
    const { screen, scale, top } = page
    const down = canvas.height / ratio
    // A height on the minimap is not the one on the page, so places go by their lines.
    const place = (height: number): number => this.shown?.heights.placeOf(height) ?? 0
    this.show({
      shade: shadeOf(screen, scale, top),
      press: (at) => ({ place: place(pressedPlace(screen, scale, top, at)) }),
      drag: (to) => {
        const above = draggedPlace(screen, scale, down, to)
        if (above === 'end') return 'end'
        // The line the shade is pinned to goes where it is pinned, so the shade stays in hand.
        const below = pinOf(above, screen.total - screen.height) * screen.height
        return { place: place(above + below), below }
      },
    })
    const context = canvas.getContext('2d')
    if (context === null) return
    context.clearRect(0, 0, canvas.width, canvas.height)
    const state = this.view.state
    let color = ''
    const fill = (
      token: string,
      x: number,
      y: number,
      width: number,
      height: number,
      strength = isPage(token) ? MARK_ALPHA : 1,
    ): void => {
      const wanted = this.inkOf(token)
      if (wanted !== color) {
        context.fillStyle = wanted
        color = wanted
      }
      context.globalAlpha = strength
      context.fillRect(x, y, width, height)
      context.globalAlpha = 1
    }
    const selected = finder(state.selection.ranges.filter((range) => !range.empty))
    const hits = finder(searchHitsOf(state))
    paintPage(
      state,
      page,
      {
        across: canvas.width,
        down: canvas.height,
        ratio,
        wrap: this.view.lineWrapping,
        highlighter,
        under: { token: SELECTION, within: selected, ...inkOver(selectedTextOf(this.view)) },
        over: {
          token: FOUND,
          within: (from, to) => [...(this.matches?.within(from, to) ?? []), ...hits(from, to)],
        },
      },
      {
        fill,
        tint: (token, y, width, height, strength = BAND) => {
          fill(token, 0, y, width, height, strength)
        },
        picture: (image, x, y, width, height) => {
          context.globalAlpha = MARK_ALPHA
          context.drawImage(image, x, y, width, height)
          context.globalAlpha = 1
        },
        shape: (token, path, view, x, y, size) => {
          const wanted = this.inkOf(token)
          if (wanted === '') return
          context.save()
          context.fillStyle = wanted
          context.globalAlpha = MARK_ALPHA
          context.translate(x, y)
          context.scale(size / view, size / view)
          context.fill(shapeOf(path))
          context.restore()
          // `save` and `restore` took the color the next `fill` has set along with them.
          color = ''
        },
      },
    )
  }

  private inkOf(token: string): string {
    let held = this.colors.get(token)
    if (held === undefined) {
      const probe = this.probe
      if (probe === null) return ''
      probe.style.color = `var(--${token})`
      held = getComputedStyle(probe).color
      this.colors.set(token, held)
    }
    return held
  }
}

const plugin = ViewPlugin.fromClass(Minimap)

/** The room the minimap takes at the right of a view, in CSS pixels, as the view is now. */
export function minimapWidth(view: EditorView): number {
  const held = view.plugin(plugin)
  return held === null || held.fitted ? 0 : (sizeIn(view)?.width ?? 0)
}

/** A caret brought into view lands left of the minimap. */
const margins = EditorView.scrollMargins.of((view) => {
  const width = view.plugin(plugin)?.width ?? 0
  return width === 0 ? null : { right: width }
})

const theme = EditorView.baseTheme({
  '.cm-md-minimap': {
    position: 'absolute',
    top: '0',
    // Over the text scrolled sideways beneath it, which it hides.
    zIndex: '1',
    overflow: 'hidden',
    backgroundColor: 'var(--background)',
    userSelect: 'none',
    cursor: 'default',
    touchAction: 'none',
  },
  '.cm-md-minimap canvas': { display: 'block' },
  '.cm-md-minimap-shade': {
    position: 'absolute',
    left: '0',
    right: '0',
    backgroundColor: 'var(--minimap-shade)',
    opacity: '0',
    transition: 'opacity 120ms ease',
    pointerEvents: 'none',
  },
  '.cm-md-minimap:is([data-over], [data-dragging]) .cm-md-minimap-shade': {
    opacity: '1',
  },
  '.cm-md-minimap span': { display: 'none' },
})

/** The minimap of a document tab. The theme preview does not take it. */
export function minimap(): Extension {
  return [sinceShown, plugin, margins, theme]
}

/** Gives every view that is showing one update, so it asks the setting again. */
export function refreshMinimap(): void {
  for (const view of views) view.dispatch({ effects: refresh.of(null) })
}
