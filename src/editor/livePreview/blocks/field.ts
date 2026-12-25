/**
 * The block layer: widgets that replace whole lines (tables, images, the frontmatter row). CodeMirror lets only directly provided decorations change block structure, so this is a
 * `StateField`, not a plugin.
 *
 * The field keeps one decoration set and edits it instead of rebuilding it:
 *
 * - an edit maps the set through the changes, then rescans only the lines around the change,
 *   grown to the whole of every block it removes or that a selection hides (a table can swallow
 *   the lines after it or let them go, so the old reach is looked at again, and what a rescanned
 *   block now covers is cleared);
 * - a selection that moves rescans the blocks the old selection touched and the ones the new one
 *   touches, because a block is drawn only while no selection touches it;
 * - when the parser advances, the stretch it has newly parsed is scanned.
 *
 * Because a block that a selection touches is removed in the same transaction that moved the
 * selection, no selection ever sits inside a replacement, so there is no transaction filter to
 * keep a caret out (ISC-183).
 */
import { syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  EditorState,
  Facet,
  StateEffect,
  StateField,
  Transaction,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { changedDefinitions, definitionField } from '../../definitions'
import { footnoteField, footnoteUse, renumberedFootnotes } from '../../footnotes'
import { htmlChanged, htmlSetting } from '../../html'
import { mathChanged, mathSetting } from '../../math'
import { livePreviewSetting, mermaidChanged, mermaidSetting } from '../../mermaid'
import { MermaidWidget } from './diagramWidget'
import { HtmlBlockWidget } from './htmlBlock'
import { imageRefresh } from './imageRefresh'
import { diagramEscape } from './diagramSource'
import { frontmatterRow } from './frontmatterRow'
import { imageSelection, isSelected, selectedImageOf, type SelectedImage } from './imageSelect'
import { isReading, revealRanges } from '../../readingView'
import { agreeFrom, enclose, widen, type Span } from './reach'
import { scanBlocks, touchesRange, type BlockItem, type ReferenceUse } from './scan'
import { SvgBlockWidget } from './svgBlock'
import { blockTheme } from './theme'
import {
  FrontmatterWidget,
  ImageWidget,
  MathBlockWidget,
  TableWidget,
  type BlockWidget,
} from './widgets'

interface BlockValue {
  readonly set: DecorationSet
  /** How far into the document the blocks have been scanned. The parser may be ahead of it. */
  readonly parsedTo: number
  /**
   * Where the blocks are that a selection touches, so are not drawn. Without it nothing would
   * remember how far a hidden table reached once an edit changed it.
   */
  readonly hidden: readonly Span[]
  /**
   * The images that refer to a definition and the tables with a footnote, drawn or not: a change to
   * what they show is an edit somewhere else.
   */
  readonly uses: readonly ReferenceUse[]
  /** The labels whose definition is being typed in, whose images wait for a pause. */
  readonly typed: ReadonlySet<string>
  /** The stretches the last transaction scanned. Kept so a test can see how little that was. */
  readonly scanned: readonly Span[]
  /** The width of the text column that picture heights are guessed for, or 0 while untold. */
  readonly column: number
}

/** A block as the page draws it, for the tests and the perf probes. */
export interface BlockInfo {
  readonly kind: BlockItem['kind']
  readonly from: number
  readonly to: number
  readonly widget: BlockWidget
  readonly estimatedHeight: number
}

function decorationFor(
  item: BlockItem,
  selected: SelectedImage | null,
  column: number,
): ReturnType<Decoration['range']> {
  if (item.kind === 'frontmatter') {
    return Decoration.replace({
      widget: new FrontmatterWidget(item.source, item.reading ? 'hidden' : 'closed'),
      block: true,
    }).range(item.from, item.to)
  }
  if (item.kind === 'image') {
    return Decoration.replace({
      widget: new ImageWidget(item, isSelected(selected, item), column),
      block: item.block,
    }).range(item.from, item.to)
  }
  if (item.kind === 'math') {
    return Decoration.replace({
      widget: new MathBlockWidget(item),
      block: true,
    }).range(item.from, item.to)
  }
  if (item.kind === 'mermaid') {
    return Decoration.replace({
      widget: new MermaidWidget(item, isSelected(selected, item)),
      block: true,
    }).range(item.from, item.to)
  }
  if (item.kind === 'html') {
    return Decoration.replace({
      widget: new HtmlBlockWidget(item),
      block: true,
    }).range(item.from, item.to)
  }
  if (item.kind === 'svg') {
    return Decoration.replace({
      widget: new SvgBlockWidget(item, column),
      block: true,
    }).range(item.from, item.to)
  }
  return Decoration.replace({
    widget: new TableWidget(item),
    block: true,
  }).range(item.from, item.to)
}

/** Sorts spans and joins the ones that overlap or touch. */
function merge(spans: Span[]): Span[] {
  const sorted = spans.filter((span) => span.to >= span.from).sort((a, b) => a.from - b.from)
  const merged: Span[] = []
  for (const span of sorted) {
    const last = merged[merged.length - 1]
    if (last !== undefined && span.from <= last.to) last.to = Math.max(last.to, span.to)
    else merged.push({ ...span })
  }
  return merged
}

/** Whether two spans share more than an edge. */
function overlaps(a: Span, b: Span): boolean {
  return a.from < b.to && b.from < a.to
}

/**
 * `span` grown to take in every drawn block and every hidden block it overlaps, until it takes in
 * no more: a block that is removed is scanned again over its whole old reach, not only where the
 * edit was.
 */
function grow(span: Span, set: DecorationSet, hidden: readonly Span[]): Span {
  const grown = { ...span }
  let changed = true
  while (changed) {
    changed = false
    const take = (other: Span): void => {
      if (!overlaps(grown, other) || (other.from >= grown.from && other.to <= grown.to)) return
      grown.from = Math.min(grown.from, other.from)
      grown.to = Math.max(grown.to, other.to)
      changed = true
    }
    set.between(grown.from, grown.to, (from, to) => {
      if (to > from) take({ from, to })
    })
    for (const other of hidden) take(other)
  }
  return grown
}

/** Removes what overlaps `[from, to]` strictly, and the empty blocks an edit can leave. */
function clear(set: DecorationSet, from: number, to: number): DecorationSet {
  return set.update({
    // Strict, like the scan: a block that only touches the edge is not part of it. An empty
    // one is what an edit leaves of a block whose whole text it deleted (an undo of a paste);
    // it can sit on that edge, so it goes whatever its place.
    filter: (start, end) => end > start && (end <= from || start >= to),
    filterFrom: from,
    filterTo: to,
  })
}

/** Removes what overlaps each span and draws again what the scan finds there. */
function rescan(
  state: EditorState,
  value: Pick<BlockValue, 'set' | 'hidden' | 'uses'>,
  spans: readonly Span[],
  limit: number,
  selected: SelectedImage | null,
  column: number,
): Pick<BlockValue, 'set' | 'hidden' | 'uses' | 'scanned'> {
  const scanned: Span[] = []
  let { set } = value
  let hidden = [...value.hidden]
  let { uses } = value
  for (const first of spans) {
    const span = grow(first, set, hidden)
    const from = span.from
    const to = Math.min(span.to, limit)
    if (to < from) continue
    scanned.push({ from, to })
    set = clear(set, from, to)
    hidden = hidden.filter((other) => !overlaps(other, { from, to }))
    const ranges = revealRanges(state)
    const used: ReferenceUse[] = []
    const items = scanBlocks(state, [{ from, to }], used)
    if (uses.length + used.length > 0) {
      // The scan also gives what only touches the span, which is kept from before.
      const again = new Set(used.map((use) => use.from))
      const kept = uses.filter((use) => !overlaps(use, { from, to }) && !again.has(use.from))
      uses = [...kept, ...used]
    }
    // A block can reach past the span (a table that now swallows the lines after it), and what it
    // covers is no longer a block of its own.
    for (const item of items) set = clear(set, item.from, item.to)
    const add: ReturnType<Decoration['range']>[] = []
    for (const item of items) {
      if (touchesRange(ranges, item.from, item.to)) hidden.push({ from: item.from, to: item.to })
      else add.push(decorationFor(item, selected, column))
    }
    if (add.length > 0) set = set.update({ add, sort: true })
  }
  return { set, hidden, uses, scanned }
}

/**
 * Says the folder the images are read from has changed (a document got its first file, or its file
 * moved), so every picture is resolved again. Without it, a picture whose link text did not change
 * keeps the address it had, and loads from a folder that may be gone.
 */
export const imagesMoved = StateEffect.define<null>()

export interface PictureColumn {
  /** The width of the text column. */
  readonly column: number
  /** What the editor has on the page, whose heights it measures for itself. */
  readonly drawn: Span
}

/**
 * Says how wide the text column is, once sizes of pictures not yet drawn are known or the width has
 * changed (the preview minimap, which loads pictures the editor has not). A picture off the page
 * whose height that changes gets a new widget, which has CodeMirror ask for its height again. One
 * on the page is left alone: a height set for it there moved the text while scrolling (ISC-72).
 */
export const pictureColumn = StateEffect.define<PictureColumn>()

/** The pictures on lines of their own outside `drawn`, with where they are. */
function* unseen(
  set: DecorationSet,
  drawn: Span,
): Generator<{
  from: number
  to: number
  value: Decoration
  widget: ImageWidget | SvgBlockWidget
}> {
  for (const at = set.iter(); at.value !== null; at.next()) {
    const { from, to, value } = at
    const widget = (value.spec as { widget: BlockWidget }).widget
    if (!(widget instanceof SvgBlockWidget) && !(widget instanceof ImageWidget && widget.block))
      continue
    if (from <= drawn.to && to >= drawn.from) continue
    yield { from, to, value, widget }
  }
}

/** Whether telling `state` this would change a picture's guess, now or at a rescan. */
export function picturesNeedColumn(state: EditorState, told: PictureColumn): boolean {
  const value = state.field(blockField, false)
  if (value === undefined) return false
  for (const { widget } of unseen(value.set, told.drawn)) {
    if (value.column !== told.column || !widget.inColumn(told.column).eq(widget)) return true
  }
  return false
}

/** `set` with new widgets for the pictures off the page whose height is not what was guessed. */
function resized(set: DecorationSet, { column, drawn }: PictureColumn): DecorationSet {
  const stale = new Set<Decoration>()
  const add: ReturnType<Decoration['range']>[] = []
  for (const { from, to, value, widget } of unseen(set, drawn)) {
    const next = widget.inColumn(column)
    if (next.eq(widget)) continue
    stale.add(value)
    add.push(Decoration.replace({ widget: next, block: true }).range(from, to))
  }
  if (add.length === 0) return set
  return set.update({ filter: (_from, _to, value) => !stale.has(value), add, sort: true })
}

/** Says the typing in a definition has paused, so the images that wait for it are drawn again. */
const definitionsSettled = StateEffect.define<null>()

const NO_LABELS: ReadonlySet<string> = new Set()

function update(value: BlockValue, tr: Transaction): BlockValue {
  const selectionMoved = tr.docChanged || !tr.startState.selection.eq(tr.newSelection)
  const treeTo = syntaxTree(tr.state).length
  let { set, parsedTo, hidden, uses } = value
  const dirty: Span[] = []

  if (tr.docChanged) {
    set = set.map(tr.changes)
    hidden = hidden.map((span) => ({
      from: tr.changes.mapPos(span.from, -1),
      to: tr.changes.mapPos(span.to, 1),
    }))
    uses = uses.map((use) => ({
      ...use,
      from: tr.changes.mapPos(use.from, -1),
      to: tr.changes.mapPos(use.to, 1),
    }))
    parsedTo = tr.changes.mapPos(parsedTo, -1)
    const known = Math.min(parsedTo, treeTo)
    tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      const after = enclose(tr.state, widen(tr.state, fromB, toB, 1))
      dirty.push(after)
      // What the old text around the edit was one block of can be many now, and an opened or
      // closed fence can change what blocks follow far below the edit.
      const before = enclose(tr.startState, widen(tr.startState, fromA, toA, 1))
      const to = Math.max(after.to, tr.changes.mapPos(before.to, 1))
      dirty.push({ from: tr.changes.mapPos(before.from, -1), to: agreeFrom(tr, to, known) })
    })
  }
  if (selectionMoved) {
    const before = tr.docChanged ? tr.startState.selection.map(tr.changes) : tr.startState.selection
    for (const range of [...before.ranges, ...tr.newSelection.ranges]) {
      dirty.push(widen(tr.state, range.from, range.to, 0))
    }
  }
  // An image that was selected or is now: its outline and handle come and go without the text or
  // the caret moving, so it needs its own redraw.
  const selected = selectedImageOf(tr.state)
  const wasSelected = selectedImageOf(tr.startState)
  if (selected?.from !== wasSelected?.from || selected?.to !== wasSelected?.to) {
    // The new one is in the new text already; the old one is in the text before the change.
    if (selected !== null) dirty.push(widen(tr.state, selected.from, selected.to, 0))
    if (wasSelected !== null) {
      const from = Math.min(tr.changes.mapPos(wasSelected.from, -1), tr.newDoc.length)
      const to = Math.min(tr.changes.mapPos(wasSelected.to, 1), tr.newDoc.length)
      dirty.push(widen(tr.state, from, to, 0))
    }
  }
  if (
    isReading(tr.startState) !== isReading(tr.state) ||
    tr.effects.some(
      (effect) =>
        effect.is(imagesMoved) ||
        effect.is(mathChanged) ||
        effect.is(mermaidChanged) ||
        effect.is(htmlChanged),
    )
  )
    dirty.push({ from: 0, to: treeTo })
  let { typed } = value
  let redefined = changedDefinitions(tr.state)
  if (redefined.size > 0 || typed.size > 0) {
    const all = redefined.size === 0 ? typed : new Set([...typed, ...redefined])
    // Every key in an address makes another one, and none but the last is worth asking a server for.
    const typing =
      tr.isUserEvent('input.type') ||
      tr.isUserEvent('delete.backward') ||
      tr.isUserEvent('delete.forward')
    const settled = tr.effects.some((effect) => effect.is(definitionsSettled))
    const waits = !settled && (typing || redefined.size === 0)
    typed = waits ? all : NO_LABELS
    redefined = waits ? NO_LABELS : all
  }
  if (redefined.size > 0) {
    for (const { from, to, label } of uses) if (redefined.has(label)) dirty.push({ from, to })
    // `[!note]: address` makes callouts of that type plain quotes, and a formula in one has its bar.
    if ([...redefined].some((label) => label.startsWith('!'))) dirty.push({ from: 0, to: treeTo })
  }
  const renumbered = new Set([...renumberedFootnotes(tr.state)].map(footnoteUse))
  if (renumbered.size > 0)
    for (const { from, to, label } of uses) if (renumbered.has(label)) dirty.push({ from, to })
  if (treeTo > parsedTo) dirty.push({ from: parsedTo, to: treeTo })
  parsedTo = Math.min(treeTo, tr.newDoc.length)
  let { column } = value
  for (const effect of tr.effects) {
    if (!effect.is(pictureColumn)) continue
    column = effect.value.column
    set = resized(set, effect.value)
  }

  if (dirty.length === 0) return { set, parsedTo, hidden, uses, typed, column, scanned: [] }
  const result = rescan(tr.state, { set, hidden, uses }, merge(dirty), treeTo, selected, column)
  return { ...result, parsedTo, typed, column }
}

/** How long the typing in a definition pauses before the images that use it are drawn again. */
export const DEFINITION_PAUSE = 300

const definitionPause = ViewPlugin.fromClass(
  class {
    #timer: ReturnType<typeof setTimeout> | undefined
    #waiting: ReadonlySet<string> = NO_LABELS

    constructor(view: EditorView) {
      this.#follow(view)
    }

    update(update: ViewUpdate): void {
      this.#follow(update.view)
    }

    destroy(): void {
      clearTimeout(this.#timer)
    }

    #follow(view: EditorView): void {
      const typed = view.state.field(blockField, false)?.typed ?? NO_LABELS
      if (typed === this.#waiting) return
      this.#waiting = typed
      clearTimeout(this.#timer)
      if (typed.size === 0) return
      this.#timer = setTimeout(() => {
        view.dispatch({ effects: definitionsSettled.of(null) })
      }, DEFINITION_PAUSE)
    }
  },
)

/** The replaced lines that a step of the caret enters (`stepIntoBlock`), from each layer that has some. */
export const steppedInto = Facet.define<(state: EditorState) => DecorationSet>()

export const blockField = StateField.define<BlockValue>({
  create(state) {
    const treeTo = syntaxTree(state).length
    const result = rescan(
      state,
      { set: Decoration.none, hidden: [], uses: [] },
      [{ from: 0, to: treeTo }],
      treeTo,
      null,
      0,
    )
    return { ...result, parsedTo: treeTo, typed: NO_LABELS, column: 0 }
  },
  update,
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.set),
    steppedInto.of((state) => state.field(field, false)?.set ?? Decoration.none),
  ],
})

/**
 * CodeMirror moves the caret one line down by asking where the pointer would land one line lower,
 * and a block widget has no line of text to land on, so a step from the line above a block ends
 * on the line below it and the block is never entered (found in the real window; jsdom has no
 * layout to show it). This sends such a step into the block instead: down lands on its first line
 * and up on its last, which touches the block and shows its source.
 *
 * It applies only to a single caret moved by the keyboard (`select`, not a click or a search) onto
 * the line just past a drawn block that starts on the very next line. Above a block that starts the
 * document (a frontmatter) there is no such line, and a step up ends at the start of the block. Ctrl+Home ends there too and is
 * left alone: only a vertical step has a goal column.
 */
const stepIntoBlock = EditorState.transactionFilter.of(
  (tr): Transaction | readonly TransactionSpec[] => {
    if (tr.docChanged || tr.selection === undefined) return tr
    if (tr.annotation(Transaction.userEvent) !== 'select') return tr
    const before = tr.startState.selection
    if (before.ranges.length !== 1 || !before.main.empty) return tr
    if (tr.selection.ranges.length !== 1 || !tr.selection.main.empty) return tr
    const layers = tr.startState.facet(steppedInto)
    if (layers.length === 0) return tr
    const doc = tr.startState.doc
    const from = before.main.head
    const to = tr.selection.main.head
    if (to === from) return tr
    const down = to > from
    const probe = down ? doc.lineAt(from).to + 1 : doc.lineAt(from).from - 1
    if (probe < 0 || probe > doc.length) return tr
    let block: { from: number; to: number } | undefined
    for (const layer of layers) {
      layer(tr.startState).between(probe, probe, (start, end) => {
        if (down ? start === probe : end === probe) block = { from: start, to: end }
        return false
      })
    }
    if (block === undefined) return tr
    const past = down ? doc.lineAt(block.to).number + 1 : doc.lineAt(block.from).number - 1
    const atStart =
      !down && block.from === 0 && to < block.to && tr.selection.main.goalColumn !== undefined
    if (doc.lineAt(to).number !== past && !atStart) return tr
    return [
      tr,
      {
        selection: EditorSelection.cursor(down ? block.from : block.to),
        scrollIntoView: true,
        userEvent: 'select',
        sequential: true,
      },
    ]
  },
)

/** The block layer and its theme. */
export function blockLayer(): Extension {
  return [
    blockTheme,
    mathSetting,
    htmlSetting,
    mermaidSetting,
    livePreviewSetting,
    imageSelection(),
    diagramEscape(),
    imageRefresh(),
    definitionField,
    footnoteField,
    blockField,
    definitionPause,
    frontmatterRow,
    stepIntoBlock,
  ]
}

/** The blocks drawn now, in document order. Empty for a state without the layer. */
export function blocksOf(state: EditorState): BlockInfo[] {
  const value = state.field(blockField, false)
  if (value === undefined) return []
  const blocks: BlockInfo[] = []
  value.set.between(0, state.doc.length, (from, to, decoration) => {
    const widget = (decoration.spec as { widget: BlockWidget }).widget
    blocks.push({ kind: widget.kind, from, to, widget, estimatedHeight: widget.estimatedHeight })
  })
  return blocks
}

/** The stretches the last transaction scanned, for the tests. */
export function blockScans(state: EditorState): readonly Span[] {
  return state.field(blockField, false)?.scanned ?? []
}
