/**
 * Folds whose body holds blank lines, drawn over the document (issue #34). The body of an open fold is
 * the document itself, so everything in it is drawn and edited as it is anywhere else. Only the tags
 * are replaced: the opening lines by a title row, the closing tag by nothing. A closed fold is one
 * replacement from its opening tag to its end, which covers whatever the other layers draw in it.
 *
 * The title row is a replacement inside a line and not a block, so the line keeps the place it has in a
 * list item, and the arrow keys reach it. HTML in a quote is not drawn, and neither is a fold there.
 *
 * Whether a fold is open is kept here, by the place of its opening tag, and never written to the
 * file. It starts as its `open` attribute says. Three rules keep text from vanishing: a fold that an
 * edit makes starts open, a selection that lands in a closed fold opens it, and a fold whose title
 * cannot be drawn is always open.
 */
import { syntaxTree } from '@codemirror/language'
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Transaction,
} from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { htmlEnabled } from '../../html'
import { isReading, revealRanges } from '../../readingView'
import { enclose, imagesMoved, steppedInto, widen, type Span } from '../blocks/field'
import { buildHtmlModel, type HtmlNode } from '../blocks/htmlModel'
import { loadableAddress, touchesRange } from '../blocks/scan'
import {
  mapFoldSites,
  pairFolds,
  scanFoldSites,
  withoutComments,
  type FoldPair,
  type FoldSite,
} from './scan'
import { FoldEndWidget, FoldHtmlWidget, FoldMoreWidget, foldTheme } from './widget'

export interface Fold {
  /** The start of the opening tag. */
  readonly from: number
  /** The end of the title: the opening tag, the summary and the HTML right under it. */
  readonly titleEnd: number
  /** The end of the closing tag, or of what holds a fold without one. */
  readonly to: number
  readonly closed: boolean
  /** What the `open` attribute says. */
  readonly attribute: boolean
  readonly open: boolean
  /** The title as drawn, or null for a fold that stays source, which is always open. */
  readonly title: { readonly source: string; readonly nodes: readonly HtmlNode[] } | null
  readonly pair: FoldPair
}

/** Text that a closed fold takes off the page. */
export interface ClosedFold extends Span {
  /** Where the opening tag starts. */
  readonly at: number
  /** The title row, or null while a selection shows the tags as source. */
  readonly title: FoldHtmlWidget | null
}

interface FoldValue {
  readonly enabled: boolean
  readonly sites: readonly FoldSite[]
  readonly folds: readonly Fold[]
  /** The replacements inside lines, and the lines with only a closing tag. */
  readonly set: DecorationSet
  readonly ends: DecorationSet
  /** The text that is not on the page. */
  readonly hidden: readonly ClosedFold[]
  /** The title rows, for the minimap. */
  readonly titles: readonly { readonly from: number; readonly widget: FoldHtmlWidget }[]
  readonly parsedTo: number
  readonly scanned: readonly Span[]
}

const NOTHING: Omit<FoldValue, 'enabled' | 'parsedTo'> = {
  sites: [],
  folds: [],
  set: Decoration.none,
  ends: Decoration.none,
  hidden: [],
  titles: [],
  scanned: [],
}

/** Opens or closes the fold whose opening tag starts at `from`. */
const setFold = StateEffect.define<{ from: number; open: boolean }>()

/** `[from, to)` without the blanks at its ends, or null when nothing is left. */
function trimmed(state: EditorState, from: number, to: number): Span | null {
  const text = state.doc.sliceString(from, to)
  const lead = text.length - text.trimStart().length
  if (lead === text.length) return null
  return { from: from + lead, to: from + text.trimEnd().length }
}

/** The tree of `source`, kept with the site it is from. */
function modelOf(state: EditorState, site: FoldSite, source: string): HtmlNode[] | null {
  const { models } = site.text
  let nodes = models.get(source)
  if (nodes === undefined) {
    nodes = buildHtmlModel(source, (address) => loadableAddress(state, address))
    models.set(source, nodes)
  }
  return nodes
}

const element = (node: HtmlNode, tag: string): boolean => node.type === 'el' && node.tag === tag

/**
 * The title of the fold whose tag starts the piece `[from, to)`: its summary first, wherever it is
 * written, then the rest of the piece, which is HTML text and not Markdown. Where the rest cannot be
 * drawn the title ends with the summary.
 */
function titleOf(
  state: EditorState,
  site: FoldSite,
  from: number,
  tagEnd: number,
  to: number,
): { titleEnd: number; title: NonNullable<Fold['title']> } | null {
  const read = (end: number): { titleEnd: number; title: NonNullable<Fold['title']> } | null => {
    const span = trimmed(state, from, end) ?? { from, to: tagEnd }
    const source = `${state.sliceDoc(from, span.to)}</details>`
    let nodes = modelOf(state, site, source)
    const fold = nodes?.[0]
    if (fold?.type !== 'el' || !fold.children.some((node) => element(node, 'summary'))) {
      // A browser gives a fold with no summary this title.
      if (/<summary[\s/>]/i.test(withoutComments(source))) return null
      const at = tagEnd - from
      nodes = modelOf(
        state,
        site,
        `${source.slice(0, at)}<summary>Details</summary>${source.slice(at)}`,
      )
      if (nodes === null) return null
    }
    const [root] = nodes ?? []
    if (nodes?.length !== 1 || root?.type !== 'el' || root.tag !== 'details') return null
    const first = root.children.findIndex((node) => element(node, 'summary'))
    const summary = root.children[first]
    if (summary === undefined) return null
    const children = [summary, ...root.children.filter((_, at) => at !== first)]
    return { titleEnd: span.to, title: { source, nodes: [{ ...root, children }] } }
  }
  const whole = read(to)
  if (whole !== null) return whole
  const text = withoutComments(state.doc.sliceString(from, to))
  const summary = /<\/summary\s*>/i.exec(text)
  // A summary that ends in another block cannot be a title row, and the fold is not without one.
  if (summary === null && /<summary[\s/>]/i.test(text)) return null
  return read(summary === null ? tagEnd : from + summary.index + summary[0].length)
}

/** The end of the text before the next lone tag of the block, or of the block. */
function pieceEnd(site: FoldSite, tag: number): number {
  const next = site.text.tags[tag + 1]
  return next === undefined ? site.to : site.from + next.from
}

/** Whether `head` is in the hidden part of `fold` when it is closed. */
function within(fold: Fold, head: number): boolean {
  return head > fold.titleEnd && (head < fold.to || (!fold.closed && head === fold.to))
}

/** The folds of `sites`, open as `openness` says. */
function readFolds(
  state: EditorState,
  sites: readonly FoldSite[],
  openness: (from: number, attribute: boolean) => boolean,
  land: boolean,
): Fold[] {
  return pairFolds(state, sites).flatMap((pair): Fold[] => {
    const site = sites[pair.open.site]
    const tag = site?.text.tags[pair.open.tag]
    if (site === undefined || tag === undefined) return []
    const from = site.from + tag.from
    const read = pair.unread
      ? null
      : titleOf(state, site, from, site.from + tag.to, pieceEnd(site, pair.open.tag))
    const fold: Fold = {
      from,
      titleEnd: read?.titleEnd ?? site.from + tag.to,
      to: Math.max(pair.end, read?.titleEnd ?? 0),
      closed: pair.close !== null,
      attribute: tag.open,
      open: openness(from, tag.open),
      title: read?.title ?? null,
      pair,
    }
    // The end of a fold that is not read yet is not known, so a caret below it can look like one in it.
    const opened =
      land && !pair.unread && state.selection.ranges.some((range) => within(fold, range.head))
    return [opened ? { ...fold, open: true } : fold]
  })
}

/** True when `fold` hides its body. */
const isClosed = (fold: Fold): boolean => !fold.open && fold.title !== null

function toggle(view: EditorView, pos: number, open?: boolean): void {
  const fold = foldsOf(view.state).find((found) => found.from === pos || found.titleEnd === pos)
  if (fold === undefined) return
  const next = open ?? !fold.open
  const { doc, selection } = view.state
  const inside =
    !next && selection.ranges.some((range) => range.head >= fold.from && range.head <= fold.to)
  // The caret goes to the line after the fold, or to the one before it when the fold is the last.
  const line = doc.lineAt(fold.from)
  const out = fold.to < doc.length ? doc.lineAt(fold.to).to + 1 : line.from - 1
  view.dispatch({
    effects: setFold.of({ from: fold.from, open: next }),
    ...(inside && out >= 0 ? { selection: { anchor: Math.min(out, doc.length) } } : {}),
  })
}

const more = Decoration.replace({
  widget: new FoldMoreWidget((view, pos) => {
    toggle(view, pos, true)
  }),
})
const gone = Decoration.replace({})
/** The line of a drawn title or piece of HTML: text of the document, not source. */
const drawnLine = Decoration.line({ class: 'cm-md-fold-line' })
const endLine = Decoration.replace({ widget: new FoldEndWidget(), block: true })

/** The decorations of `folds`, and the text they take off the page. */
function draw(
  state: EditorState,
  sites: readonly FoldSite[],
  folds: readonly Fold[],
): Pick<FoldValue, 'set' | 'ends' | 'hidden' | 'titles'> {
  const { doc } = state
  const ranges = revealRanges(state)
  const set: Range<Decoration>[] = []
  const ends: Range<Decoration>[] = []
  const hidden: ClosedFold[] = []
  const titles: { from: number; widget: FoldHtmlWidget }[] = []
  const key = (place: { site: number; tag: number }): string =>
    `${String(place.site)}:${String(place.tag)}`
  const opening = new Map(folds.map((fold) => [key(fold.pair.open), fold]))
  const closing = new Map(
    folds.flatMap((fold) =>
      fold.pair.close === null ? [] : ([[key(fold.pair.close), fold]] as const),
    ),
  )
  /** The end of the closed fold met last: nothing in it is drawn. */
  let covered = -1

  /** Text of the block between tags, drawn as HTML. False when it stays source. */
  const between = (site: FoldSite, from: number, to: number, tagEnd = to): boolean => {
    const span = trimmed(state, from, to)
    if (span === null || span.from < covered) return false
    const source = state.sliceDoc(span.from, span.to)
    const nodes = modelOf(state, site, source)
    if (nodes === null) return false
    const end = tagEnd === to ? span.to : tagEnd
    if (!touchesRange(ranges, span.from, end))
      set.push(
        drawnLine.range(doc.lineAt(span.from).from),
        Decoration.replace({ widget: new FoldHtmlWidget(source, nodes, null) }).range(
          span.from,
          end,
        ),
      )
    return true
  }

  sites.forEach((site, at) => {
    const { tags } = site.text
    const paired = (tag: number): boolean => {
      const place = key({ site: at, tag })
      return (opening.get(place) ?? closing.get(place))?.title != null
    }
    if (!tags.some((_, tag) => paired(tag))) return
    let last = site.from
    tags.forEach((tag, index) => {
      const from = site.from + tag.from
      const to = site.from + tag.to
      const place = key({ site: at, tag: index })
      if (tag.opens) {
        // What is before the first opening tag is not part of its fold.
        if (index === 0 || tags[index - 1]?.opens === false) between(site, last, from)
        const fold = opening.get(place)
        if (fold?.title == null || fold.from < covered) return
        const shut = isClosed(fold)
        const line = doc.lineAt(fold.to)
        const end = /^\s*$/.test(line.text.slice(fold.to - line.from)) ? line.to : fold.to
        let title: FoldHtmlWidget | null = null
        const touched = touchesRange(ranges, doc.lineAt(from).from, fold.titleEnd)
        if (touched || (shut && touchesRange(ranges, end, end))) {
          if (shut && end > fold.titleEnd) set.push(more.range(fold.titleEnd, end))
        } else {
          title = new FoldHtmlWidget(fold.title.source, fold.title.nodes, {
            open: !shut,
            toggle,
          })
          titles.push({ from, widget: title })
          set.push(drawnLine.range(doc.lineAt(from).from))
          set.push(Decoration.replace({ widget: title }).range(from, shut ? end : fold.titleEnd))
        }
        if (shut) {
          hidden.push({ at: from, from: fold.titleEnd, to: end, title })
          covered = end
        }
        return
      }
      const start = last
      last = to
      if (from < covered || !paired(index)) return
      if (between(site, start, from, to)) return
      const line = doc.lineAt(from)
      const alone =
        /^[ \t]*$/.test(line.text.slice(0, from - line.from)) &&
        /^[ \t]*$/.test(line.text.slice(to - line.from))
      if (touchesRange(ranges, alone ? line.from : from, to)) return
      if (alone) ends.push(endLine.range(line.from, line.to))
      else set.push(gone.range(from, to))
    })
    if (tags.at(-1)?.opens === false) between(site, last, site.to)
  })
  return { set: Decoration.set(set, true), ends: Decoration.set(ends, true), hidden, titles }
}

/** `[from, to]` grown to the whole of the top-level blocks at its ends, which are read whole or not at all. */
function wholeBlocks(state: EditorState, from: number, to: number): Span {
  const span = { from, to }
  for (const [pos, side] of [
    [from, -1],
    [from, 1],
    [to, -1],
    [to, 1],
  ] as const) {
    let node = syntaxTree(state).resolve(pos, side)
    while (node.parent !== null && !node.parent.type.isTop) node = node.parent
    if (node.parent === null) continue
    span.from = Math.min(span.from, node.from)
    span.to = Math.max(span.to, node.to)
  }
  return span
}

/**
 * How far an edit that reads `to` characters again changes what the text is: up to the first block
 * both trees have at the same place. A code fence that an edit opens or closes turns the text far
 * below it into code or back.
 */
function agreeFrom(tr: Transaction, to: number, known: number): number {
  const { startState, state, changes } = tr
  const back = changes.invertedDesc
  const before = syntaxTree(startState).topNode
  const after = syntaxTree(state).topNode
  let end = to
  while (end < known) {
    const next = after.childAfter(end)
    // Only blanks are left.
    if (next === null) return known
    const old = before.childAfter(back.mapPos(next.from, 1))
    const oldTo = old === null ? end : changes.mapPos(old.to, -1)
    if (old !== null && next.name === old.name && next.to === oldTo) {
      if (next.from === changes.mapPos(old.from, 1)) break
    }
    end = Math.max(end + 1, next.to, oldTo)
  }
  return end
}

/** Sorts spans and joins the ones that touch. */
function joined(spans: readonly Span[]): Span[] {
  const found: Span[] = []
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = found.at(-1)
    if (last !== undefined && span.from <= last.to) last.to = Math.max(last.to, span.to)
    else found.push({ ...span })
  }
  return found
}

function create(state: EditorState): FoldValue {
  const enabled = htmlEnabled(state)
  const parsedTo = syntaxTree(state).length
  if (!enabled) return { ...NOTHING, enabled, parsedTo }
  const sites = scanFoldSites(state, 0, parsedTo)
  const scanned = [{ from: 0, to: parsedTo }]
  if (sites.length === 0) return { ...NOTHING, enabled, parsedTo, scanned }
  const folds = readFolds(state, sites, (_, attribute) => attribute, true)
  return { enabled, parsedTo, scanned, sites, folds, ...draw(state, sites, folds) }
}

function update(value: FoldValue, tr: Transaction): FoldValue {
  const { state, startState, changes } = tr
  if (htmlEnabled(state) !== value.enabled) return create(state)
  if (!value.enabled) return value
  const treeTo = syntaxTree(state).length
  const dirty: Span[] = []
  let sites = value.sites
  let parsedTo = value.parsedTo
  if (tr.docChanged) {
    const kept = mapFoldSites(sites, changes)
    parsedTo = changes.mapPos(parsedTo, -1)
    changes.iterChangedRanges((fromA, toA, fromB, toB) => {
      dirty.push(enclose(state, widen(state, fromB, toB, 1)))
      // What the old text around the edit was one block of can be many now.
      const before = enclose(startState, widen(startState, fromA, toA, 1))
      const to = Math.max(changes.mapPos(before.to, 1), toB)
      dirty.push({ from: changes.mapPos(before.from, -1), to: agreeFrom(tr, to, parsedTo) })
    })
    sites = kept
  }
  const moved = tr.effects.some((effect) => effect.is(imagesMoved))
  if (moved) {
    sites = []
    dirty.push({ from: 0, to: treeTo })
  }
  if (treeTo > parsedTo) dirty.push({ from: parsedTo, to: treeTo })
  const known = parsedTo
  parsedTo = treeTo
  const scanned = joined(
    dirty.map(({ from, to }) => wholeBlocks(state, from, Math.max(from, Math.min(to, treeTo)))),
  )
  if (scanned.length > 0) {
    const found = scanned.flatMap((span) => scanFoldSites(state, span.from, span.to))
    const kept = sites.filter(
      (site) =>
        !scanned.some((span) => site.from <= span.to && site.to >= span.from) &&
        !found.some((other) => site.from < other.to && site.to > other.from),
    )
    const seen = new Set<number>()
    sites = [...kept, ...found]
      .sort((a, b) => a.from - b.from)
      .filter((site) => !seen.has(site.from) && seen.add(site.from))
  }
  const wanted = tr.effects.filter((effect) => effect.is(setFold))
  const redrawn =
    tr.docChanged ||
    tr.selection !== undefined ||
    scanned.length > 0 ||
    wanted.length > 0 ||
    isReading(startState) !== isReading(state)
  if (!redrawn) return value.scanned.length === 0 ? value : { ...value, scanned }
  if (sites.length === 0) return { ...NOTHING, enabled: true, parsedTo, scanned }

  let folds = value.folds
  if (tr.docChanged || scanned.length > 0 || tr.selection !== undefined || wanted.length > 0) {
    const before = new Map(value.folds.map((fold) => [changes.mapPos(fold.from, 1), fold]))
    const openness = (from: number, attribute: boolean): boolean => {
      const asked = wanted.find((effect) => effect.value.from === from)
      if (asked !== undefined) return asked.value.open
      const old = before.get(from)
      if (old === undefined) return attribute || (tr.docChanged && from < known)
      return old.attribute === attribute ? old.open : attribute
    }
    // The parser reaching a fold counts too: the caret can be in it already.
    folds = readFolds(state, sites, openness, wanted.length === 0)
  }
  return { enabled: true, parsedTo, scanned, sites, folds, ...draw(state, sites, folds) }
}

const foldField = StateField.define<FoldValue>({
  create,
  update,
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.set),
    EditorView.decorations.from(field, (value) => value.ends),
    steppedInto.of((state) => state.field(field, false)?.ends ?? Decoration.none),
  ],
})

/** The layer that draws folds with blank lines in their bodies, and its theme. */
export function foldLayer(): Extension {
  return [foldTheme, foldField]
}

/** The folds of the document, in the order of their opening tags. */
export function foldsOf(state: EditorState): readonly Fold[] {
  return state.field(foldField, false)?.folds ?? []
}

const NONE: readonly ClosedFold[] = []

/** The text that closed folds take off the page. The list stays the same one until it changes. */
export function closedFolds(state: EditorState): readonly ClosedFold[] {
  return state.field(foldField, false)?.hidden ?? NONE
}

/** The title rows on the page. */
export function foldTitles(state: EditorState): FoldValue['titles'] {
  return state.field(foldField, false)?.titles ?? []
}

/** The stretches the last transaction read, for the tests. */
export function foldScans(state: EditorState): readonly Span[] {
  return state.field(foldField, false)?.scanned ?? []
}
