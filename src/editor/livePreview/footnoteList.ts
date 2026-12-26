/**
 * The footnotes of reading view: every definition with a number leaves its place and stands at the end
 * of the page, below a line, in the order of the numbers, as on GitHub (issue #48).
 *
 * The list is one block widget with a read-only editor in it, whose text is the definitions one after
 * the other. So a footnote is drawn by what draws the page, with everything that can be in one, and a
 * long list is only drawn where it is in view. That editor knows nothing but its text: numbers, link
 * definitions and places come from the page (`pageOf`).
 *
 * `listField` decides in one go which definitions are listed and which lines are gone, so none can be
 * hidden and not listed. A definition the parser has not come to stays where it is until it has.
 */
import { ensureSyntaxTree, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import { getSearchQuery, setSearchQuery } from '@codemirror/search'
import {
  EditorSelection,
  EditorState,
  StateField,
  type Extension,
  type Transaction,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { brokenLinks, linkStatus } from '../brokenLinks'
import { changedDefinitions } from '../definitions'
import { findMarks, sameQuery } from '../find'
import {
  definitionNode,
  footnoteNumbering,
  numberedDefinitions,
  renumberedFootnotes,
} from '../footnotes'
import { tokenHighlight } from '../highlight'
import { htmlChanged, htmlEnabled } from '../html'
import { linkFollower, linkNavigation } from '../links'
import { markdownSupport } from '../markdownSupport'
import { pageOf, type Page } from '../pageOf'
import { isReading, readingPage } from '../readingView'
import { syncAnnotation } from '../sync'
import { wordWrap } from '../wordWrap'
import { imagesMoved } from './blocks/field'
import { FOOTNOTE_SCALE } from './blocks/guesses'
import { imageContext } from './blocks/image'
import type { Span } from './blocks/reach'
import { diagramExpand } from './blocks/diagramZoom'
import { codeCopy } from './codeCopy'
import { quotePrefix } from './listLayout'

/** A definition in the list. */
interface Entry extends Span {
  readonly label: string
  /** How many quotes its lines are in. */
  readonly quotes: number
}

interface Listed {
  /** By number. */
  readonly entries: readonly Entry[]
  /** The whole lines that are off the page. */
  readonly hidden: readonly Span[]
  readonly set: DecorationSet
  /** The same one while the text of the list is the same. */
  readonly widget: ListWidget | null
  /** False while a definition waits for the parser. */
  readonly whole: boolean
  /** How far the parser was when the definitions were last looked up. */
  readonly parsedTo: number
}

const OFF: Listed = {
  entries: [],
  hidden: [],
  set: Decoration.none,
  widget: null,
  whole: true,
  parsedTo: 0,
}
const gone = Decoration.replace({ block: true })

/** The definition that starts at `from`, or null while the parser has not come to its end. */
function entryAt(
  state: EditorState,
  { label, from }: { readonly label: string; readonly from: number },
): Entry | null {
  const node = definitionNode(state, from)
  const treeTo = syntaxTree(state).length
  // One the parser is in the middle of can go on.
  if (node === null || (node.to >= treeTo && treeTo < state.doc.length)) return null
  let quotes = 0
  for (let up = node.parent; up !== null; up = up.parent) if (up.name === 'Blockquote') quotes++
  return { label, from, to: node.to, quotes }
}

const sameEntry = (a: Entry, b: Entry | null): boolean =>
  b !== null && a.from === b.from && a.to === b.to && a.quotes === b.quotes

/** The definitions to list, and whether that is all of them. Those `known` are not looked up again. */
function entriesOf(
  state: EditorState,
  known: ReadonlyMap<number, Entry>,
): Pick<Listed, 'entries' | 'whole'> {
  const found: Entry[] = []
  let whole = true
  for (const { label, from } of numberedDefinitions(state)) {
    const before = known.get(from)
    if (before !== undefined) {
      found.push(before)
      continue
    }
    const entry = entryAt(state, { label, from })
    if (entry === null) whole = false
    else found.push(entry)
  }
  // One inside another is drawn there.
  const places = [...found].sort((a, b) => a.from - b.from)
  const inside = new Set<Entry>()
  let end = -1
  for (const entry of places) {
    if (entry.from < end) inside.add(entry)
    else end = entry.to
  }
  return { entries: inside.size === 0 ? found : found.filter((e) => !inside.has(e)), whole }
}

/**
 * The lines the entries stand on, with the blank lines between two of them and one of those around
 * them, so what is left has the blank line it had.
 */
function linesOf(state: EditorState, entries: readonly Entry[]): Span[] {
  const { doc } = state
  const blank = (n: number): boolean => doc.line(n).text.trim() === ''
  const runs: { first: number; last: number }[] = []
  for (const { from, to } of [...entries].sort((a, b) => a.from - b.from)) {
    const first = doc.lineAt(from).number
    const last = doc.lineAt(to).number
    const run = runs.at(-1)
    let next = (run?.last ?? 0) + 1
    while (run !== undefined && next < first && blank(next)) next++
    if (run !== undefined && next >= first) run.last = Math.max(run.last, last)
    else runs.push({ first, last })
  }
  return runs.map(({ first, last }) => {
    let end = last
    while (end < doc.lines && blank(end + 1)) end++
    let start = first
    if (end === doc.lines) while (start > 1 && blank(start - 1)) start--
    else end = first === 1 || blank(first - 1) ? Math.min(end, last + 1) : last
    return { from: doc.line(start).from, to: doc.line(end).to }
  })
}

function draw(
  state: EditorState,
  { entries, whole }: Pick<Listed, 'entries' | 'whole'>,
  widget: ListWidget | null,
): Listed {
  const parsedTo = syntaxTree(state).length
  if (entries.length === 0) return { ...OFF, whole, parsedTo }
  const hidden = linesOf(state, entries)
  const list = widget ?? new ListWidget(guessHeight(state, entries))
  const end = Decoration.widget({ widget: list, block: true, side: 1 }).range(state.doc.length)
  const ranges = hidden
    .filter(({ from, to }) => to > from)
    .map(({ from, to }) => gone.range(from, to))
  return {
    entries,
    whole,
    parsedTo,
    hidden,
    widget: list,
    set: Decoration.set([...ranges, end], true),
  }
}

/** The lines around a change whose blocks can belong to a footnote, over the blank ones. */
function around(state: EditorState, from: number, to: number): Span {
  const { doc } = state
  let first = doc.lineAt(from).number - 1
  while (first > 1 && doc.line(first).text.trim() === '') first--
  let last = doc.lineAt(to).number + 1
  while (last < doc.lines && doc.line(last).text.trim() === '') last++
  return { from: doc.line(Math.max(1, first)).from, to: doc.line(Math.min(doc.lines, last)).to }
}

/** Whether `tr` changes nothing but the inside of lines of the page that have text before and after it. */
function insideText(tr: Transaction, hidden: readonly Span[]): boolean {
  const { startState, state } = tr
  const within = ({ doc }: EditorState, from: number, to: number): boolean => {
    const line = doc.lineAt(from)
    return line.to >= to && line.text.trim() !== ''
  }
  let inside = true
  tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    inside &&=
      within(startState, fromA, toA) &&
      within(state, fromB, toB) &&
      !hidden.some(({ from, to }) => fromA <= to && toA >= from)
  })
  return inside
}

function update(value: Listed, tr: Transaction): Listed {
  const { state, changes } = tr
  if (!isReading(state) || state.facet(pageOf) !== null) return OFF
  if (!isReading(tr.startState)) return draw(state, entriesOf(state, new Map()), null)
  if (!tr.docChanged) {
    if (value.whole || syntaxTree(state) === syntaxTree(tr.startState)) return value
    const known = new Map(value.entries.map((entry) => [entry.from, entry]))
    const next = entriesOf(state, known)
    return next.entries.length === value.entries.length
      ? { ...value, whole: next.whole, parsedTo: syntaxTree(state).length }
      : draw(state, next, null)
  }
  const near: Span[] = []
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => near.push(around(state, fromB, toB)))
  const move = <T extends Span>(span: T): T => {
    const from = changes.mapPos(span.from, 1)
    const to = changes.mapPos(span.to, -1)
    return from === span.from && to === span.to ? span : { ...span, from, to }
  }
  const moved = value.entries.map(move)
  const parsedTo = changes.mapPos(value.parsedTo, 1)
  const isNear = ({ from, to }: Entry): boolean =>
    near.some((span) => from <= span.to && to >= span.from)
  const far = moved.filter((entry) => !isNear(entry))
  // Most keys are typed in a paragraph and change no footnote and no number: the list only moves then.
  if (
    (value.whole || syntaxTree(state).length <= parsedTo) &&
    footnoteNumbering(state) === footnoteNumbering(tr.startState) &&
    (far.length === moved.length ||
      (insideText(tr, value.hidden) &&
        moved.every((entry) => !isNear(entry) || sameEntry(entry, entryAt(state, entry)))))
  )
    return {
      ...value,
      parsedTo,
      entries: moved,
      hidden: value.hidden.map(move),
      set: value.set.map(changes),
    }
  const known = new Map(far.map((entry) => [entry.from, entry]))
  const next = entriesOf(state, known)
  const same =
    next.entries.length === value.entries.length &&
    next.entries.every((entry, at) => {
      return known.get(entry.from) === entry && value.entries[at]?.label === entry.label
    })
  return draw(state, next, same ? value.widget : null)
}

export const listField = StateField.define<Listed>({
  create: (state) =>
    isReading(state) && state.facet(pageOf) === null
      ? draw(state, entriesOf(state, new Map()), null)
      : OFF,
  update,
  provide: (field) => EditorView.decorations.from(field, (value) => value.set),
})

const listed = (state: EditorState): Listed => state.field(listField, false) ?? OFF

/** A line of the list, and where it comes from. */
interface ListLine {
  /** Where it starts in the list. */
  readonly at: number
  /** Where its text starts on the page, and where the line does that it is in. */
  readonly page: number
  readonly line: number
  readonly length: number
}

interface ListText {
  readonly text: string
  readonly lines: readonly ListLine[]
}

const texts = new WeakMap<Listed, ListText>()

/** The text of the list: each definition without what its lines have before them for a quote or a list item. */
function textOf(state: EditorState): ListText {
  const list = listed(state)
  let held = texts.get(list)
  if (held !== undefined) return held
  const { doc } = state
  const parts: string[] = []
  const lines: ListLine[] = []
  let at = 0
  for (const { from, to, quotes } of list.entries) {
    const first = doc.lineAt(from)
    const column = from - first.from - quotePrefix(first.text, quotes)
    const last = doc.lineAt(to).number
    for (let n = first.number; n <= last; n++) {
      const line = n === first.number ? first : doc.line(n)
      let page = from
      if (n !== first.number) {
        const inside = line.text.slice(quotePrefix(line.text, quotes))
        const blanks = /^[ \t]*/.exec(inside)?.[0].length ?? 0
        page = line.to - inside.length + Math.min(blanks, column)
      }
      const part = doc.sliceString(page, line.to)
      parts.push(part)
      lines.push({ at, page, line: line.from, length: part.length })
      at += part.length + 1
    }
  }
  held = { text: parts.join('\n'), lines }
  texts.set(list, held)
  return held
}

/** Whether the page has a list. */
export const hasFootnoteList = (state: EditorState): boolean => listed(state).widget !== null

/** The lines of the list with how many letters each has, for the minimap. Empty without a list. */
export const footnoteListLines = (state: EditorState): readonly string[] =>
  listed(state).widget === null ? [] : textOf(state).text.split('\n')

/** The lines of the page that the list has taken away. */
export const footnotesHidden = (state: EditorState): readonly Span[] => listed(state).hidden

function toPage(state: EditorState, pos: number): number {
  const { lines } = textOf(state)
  let low = 0
  let high = lines.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((lines[middle]?.at ?? 0) <= pos) low = middle
    else high = middle - 1
  }
  const line = lines[low]
  return line === undefined ? 0 : line.page + Math.min(pos - line.at, line.length)
}

/** Where in the list the place `pos` of the page is drawn, or null when it is not in a listed definition. */
function toList(state: EditorState, pos: number): number | null {
  if (!listed(state).hidden.some(({ from, to }) => pos >= from && pos <= to)) return null
  const line = textOf(state).lines.find(
    ({ line: start, page, length }) => pos >= start && pos <= page + length,
  )
  return line === undefined ? null : line.at + Math.max(0, pos - line.page)
}

/** What one line of the list is guessed at, in px, and the letters it holds; the room above the first. */
const LINE_GUESS = 23
const LETTERS_GUESS = 120
const ROOM_GUESS = 60

function guessHeight(state: EditorState, entries: readonly Entry[]): number {
  let rows = 0
  for (const { from, to } of entries) {
    const lines = state.doc.lineAt(to).number - state.doc.lineAt(from).number + 1
    rows += Math.max(lines, Math.ceil((to - from) / LETTERS_GUESS))
  }
  return ROOM_GUESS + rows * LINE_GUESS
}

/** The editor in the list that each page draws now. */
const drawn = new WeakMap<EditorView, EditorView>()

/** The height of the list on the page: what it has there, or the guess while it is not drawn. */
export function footnoteListHeight(view: EditorView): number {
  const { widget } = listed(view.state)
  if (widget === null) return 0
  const height = drawn.get(view)?.dom.parentElement?.offsetHeight ?? 0
  return height > 0 ? height : widget.estimatedHeight
}

const LIST = 'cm-footnote-list'
const strong = `&.cm-editor.${LIST}`

/** The editor of the list has the room and the size of the list, and none of a pane's. */
const look = EditorView.theme({
  '&': {
    height: 'auto',
    '--doc-size': 'var(--footnotes-size)',
    '--footnote-size': '1em',
  },
  [`${strong} > .cm-scroller`]: { padding: '0', overflow: 'visible', height: 'auto' },
  [`${strong} > .cm-scroller > .cm-content`]: { padding: '0', margin: '0', maxWidth: 'none' },
})

const listTheme = EditorView.baseTheme({
  '.cm-md-footnotes': {
    '--footnotes-size': `calc(${String(FOOTNOTE_SCALE)} * var(--doc-size, 17px))`,
    paddingTop: '1.6em',
  },
  '.cm-md-footnotes-rule': { borderTop: '1px solid var(--border)', paddingBottom: '1em' },
})

/** What the list's editor starts from. `preview` is the layer that draws the page. */
function listState(view: EditorView, preview: Extension): EditorState {
  const page: Page = {
    state: () => view.state,
    place: (pos) => toPage(view.state, pos),
  }
  const { state } = view
  /** What the page's own widgets ask for: how to load a picture, follow a link and copy code. */
  const given = [
    [imageContext, state.facet(imageContext)],
    [codeCopy, state.facet(codeCopy)],
    [diagramExpand, state.facet(diagramExpand)],
  ].flatMap(([facet, value]) =>
    value === null ? [] : [(facet as typeof imageContext).of(value as never)],
  )
  const status = state.facet(linkStatus)
  const list = EditorState.create({
    doc: textOf(state).text,
    extensions: [
      pageOf.of(page),
      readingPage,
      markdownSupport(),
      preview,
      syntaxHighlighting(tokenHighlight),
      wordWrap,
      findMarks,
      look,
      EditorView.editorAttributes.of({ class: LIST }),
      linkNavigation((hit) => view.state.facet(linkFollower)?.(hit)),
      status === null ? [] : [linkStatus.of(status), brokenLinks()],
      given,
      EditorView.updateListener.of((change) => {
        if (change.geometryChanged) view.requestMeasure()
        if (change.viewportChanged) readAhead(change.view)
      }),
    ],
  })
  parse(list, 0)
  return list.update({}).state
}

/** How far past what is shown the list is parsed, in letters, and how long that may take, in ms. */
const AHEAD = 50_000
const BUDGET = 100

function parse(state: EditorState, upto: number): void {
  ensureSyntaxTree(state, Math.min(upto + AHEAD, state.doc.length), BUDGET)
}

/** Parses the part of the list that has come into view, so it is not drawn as source. */
function readAhead(list: EditorView): void {
  const done = (): boolean => syntaxTree(list.state).length >= list.viewport.to
  if (done()) return
  requestAnimationFrame(() => {
    if (!list.dom.isConnected || done()) return
    parse(list.state, list.viewport.to)
    list.dispatch({})
  })
}

class ListWidget extends WidgetType {
  readonly #height: number
  /** Set by the layer, which knows what draws the page. */
  static preview: () => Extension = () => []

  constructor(height: number) {
    super()
    this.#height = height
  }

  override get estimatedHeight(): number {
    return this.#height
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('section')
    box.className = 'cm-md-footnotes'
    const rule = document.createElement('div')
    rule.className = 'cm-md-footnotes-rule'
    box.append(rule)
    const list = new EditorView({ state: listState(view, ListWidget.preview()), parent: box })
    drawn.set(view, list)
    mirror(view, list)
    // It is measured once it is on the page.
    view.requestMeasure({
      read: () => undefined,
      write: () => {
        list.requestMeasure()
      },
    })
    return box
  }

  /** `listFollower` has given the list its new text by now. */
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    return drawn.get(view)?.dom.parentElement === dom
  }

  override destroy(dom: HTMLElement): void {
    const editor = dom.querySelector<HTMLElement>(`.${LIST}`)
    if (editor !== null) EditorView.findFromDOM(editor)?.destroy()
  }
}

/** The one stretch in which two texts differ. */
function difference(
  before: string,
  now: string,
): { from: number; to: number; insert: string } | null {
  if (before === now) return null
  const most = Math.min(before.length, now.length)
  let start = 0
  while (start < most && before[start] === now[start]) start++
  let end = 0
  while (end < most - start && before.at(-1 - end) === now.at(-1 - end)) end++
  return { from: start, to: before.length - end, insert: now.slice(start, now.length - end) }
}

/** Gives the list what the page searches for, and the match the page is on. */
function mirror(view: EditorView, list: EditorView): void {
  const { state } = view
  const { from, to } = state.selection.main
  const start = from === to ? null : toList(state, from)
  const end = start === null ? null : toList(state, to)
  list.dispatch({
    effects: setSearchQuery.of(getSearchQuery(state)),
    selection:
      start === null || end === null
        ? EditorSelection.single(0)
        : EditorSelection.single(start, end),
  })
}

/** Keeps the list that is drawn in step with the page. */
const listFollower = ViewPlugin.define((view) => ({
  update(change: ViewUpdate): void {
    const list = drawn.get(view)
    const { state, startState } = change
    const now = listed(state)
    if (list === undefined || now.widget === null) return
    const effects = change.transactions.flatMap((tr) => tr.effects)
    const moved = effects.some((effect) => effect.is(imagesMoved))
    const changes =
      now.widget === listed(startState).widget
        ? null
        : difference(list.state.doc.toString(), textOf(state).text)
    // Numbers and definitions are the page's: when they change, the same text is drawn anew.
    const redraw = renumberedFootnotes(state).size > 0 || changedDefinitions(state).size > 0
    if (changes !== null || moved || redraw)
      list.dispatch({
        ...(changes === null ? {} : { changes }),
        effects: [
          ...(moved ? [imagesMoved.of(null)] : []),
          ...(redraw ? [htmlChanged.of(htmlEnabled(state))] : []),
        ],
        annotations: syncAnnotation.of(true),
      })
    if (changes !== null || change.selectionSet || !sameQuery(startState, state)) mirror(view, list)
  },
}))

/** The frames a jump into the list may take: the list is drawn, then its lines find their heights. */
const SETTLE_FRAMES = 12
const jumps = new WeakMap<EditorView, symbol>()

/** Scrolls the page to the place `pos` of it, which is drawn in the list. */
function bring(view: EditorView, pos: number, y: string, margin: number): void {
  const jump = Symbol()
  jumps.set(view, jump)
  let left = SETTLE_FRAMES
  let last = Number.NaN
  const step = (): void => {
    const at = toList(view.state, pos)
    if (jumps.get(view) !== jump || !view.dom.isConnected || at === null) return
    const scroller = view.scrollDOM
    const list = drawn.get(view)
    const there = list?.dom.isConnected === true
    if (!there) scroller.scrollTop = scroller.scrollHeight
    else {
      const edge = scroller.getBoundingClientRect().top
      const block = list.lineBlockAt(at)
      const top = list.documentTop + block.top - edge
      const room = scroller.clientHeight - block.height
      const seen = top >= 0 && top <= room
      if (y === 'center') scroller.scrollTop += top - room / 2
      else if (y === 'end') scroller.scrollTop += top - room + margin
      else if (y === 'start' || !seen) scroller.scrollTop += top - margin
    }
    if (there && Math.abs(scroller.scrollTop - last) < 1) return
    last = scroller.scrollTop
    if (--left > 0) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/** A jump to a definition (a number, a match, a line) goes to where the list has it. */
const listScroll = EditorView.scrollHandler.of((view, range, options) => {
  if (toList(view.state, range.head) === null) return false
  bring(view, range.head, options.y ?? 'nearest', options.yMargin ?? 5)
  return true
})

/** The list of reading view. `preview` gives the layer that draws a page, for the list's own editor. */
export function footnoteList(preview: () => Extension): Extension {
  ListWidget.preview = preview
  return [listTheme, listField, listFollower, listScroll]
}
