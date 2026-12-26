import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, indentUnit, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  Prec,
  StateEffect,
  ChangeSet,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type StateCommand,
  type Transaction,
} from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { autoCloseFence } from './autoCloseFence'
import { columnsOf, itemOf } from './livePreview/listLayout'

/**
 * List editing: Enter continues a list (CodeMirror's `insertNewlineContinueMarkup`, which also
 * turns `- [x]` into a fresh `- [ ]`), Enter on an empty item ends the list or steps out one level,
 * and Tab and Shift+Tab move an item, with everything nested under it, one level in or out, and
 * count the numbered items again from there on.
 * In a quote they work behind the quote bars. Outside a list they fall through to the editor's own
 * Tab keys (`create.ts`).
 */

/** A node of the syntax tree, typed without a direct `@lezer/common` dependency (as in scan.ts). */
type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

/** A list item line with nothing after its marker (and its task box). */
const EMPTY_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]*$/

function treeAt(state: EditorState, pos: number) {
  return ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state)
}

/** The list item whose own first line is the line holding `pos`, or null. */
function itemOnLine(state: EditorState, pos: number): SyntaxNode | null {
  const line = state.doc.lineAt(pos)
  // Past the blanks and quote bars in front. A `>` that is no quote bar, as in code, resolves to a
  // node outside any item that starts on this line.
  const indent = /^(?:[ \t]*>)*\s*/.exec(line.text)?.[0].length ?? 0
  for (
    let node: SyntaxNode | null = treeAt(state, line.to).resolveInner(line.from + indent, 1);
    node;
    node = node.parent
  ) {
    if (node.name === 'ListItem')
      return state.doc.lineAt(node.from).number === line.number ? node : null
  }
  return null
}

/** The item a list item is nested in, or null for a top-level item. */
function parentItem(item: SyntaxNode): SyntaxNode | null {
  for (let node = item.parent; node; node = node.parent) {
    if (node.name === 'ListItem') return node
    if (node.name === 'Document' || node.name === 'Blockquote') return null
  }
  return null
}

/** The leading spaces and tabs of a line. */
function leadOf(text: string): string {
  return /^[ \t]*/.exec(text)?.[0] ?? ''
}

/** One line of a list item, split where the item's own indentation starts. */
interface ItemLine {
  /** Where the text after `bars` starts in the document. */
  readonly from: number
  /**
   * The quote bars around the item and what comes before them, with the one blank that belongs to
   * the last bar. A bar with no blank counts as having its space, which `gap` then holds.
   */
  readonly bars: string
  /** The space to write before any indentation when the last bar has none, or nothing. */
  readonly gap: string
  /** The whitespace after the bars. */
  readonly lead: string
  /** Everything after the bars, `lead` included. */
  readonly text: string
}

/**
 * Splits line `n` of `item` after the quote bars around the item, or gives null when the line lacks
 * one of them (a lazy line, which continues a paragraph wherever it stands). The bars come from the
 * tree, since a `>` can also be text or belong to a quote inside the item.
 */
function itemLine(state: EditorState, item: SyntaxNode, n: number): ItemLine | null {
  const line = state.doc.line(n)
  let quotes = 0
  for (let node = item.parent; node; node = node.parent) if (node.name === 'Blockquote') quotes++
  let end = 0
  let gap = ''
  if (quotes > 0) {
    const marks: number[] = []
    treeAt(state, line.to).iterate({
      from: line.from,
      to: line.to,
      enter: (node) => {
        if (node.name === 'QuoteMark' && node.from >= line.from) marks.push(node.to - line.from)
      },
    })
    const last = marks[quotes - 1]
    if (last === undefined) return null
    const spaced = /[ \t]/.test(line.text.charAt(last))
    end = spaced ? last + 1 : last
    gap = spaced ? '' : ' '
  }
  const text = line.text.slice(end)
  return {
    from: line.from + end,
    bars: line.text.slice(0, end) + gap,
    gap,
    lead: leadOf(text),
    text,
  }
}

/** The line an item starts on. */
function firstLine(state: EditorState, item: SyntaxNode): ItemLine | null {
  return itemLine(state, item, state.doc.lineAt(item.from).number)
}

/** Columns `text` takes up after `bars`, a tab reaching the next tab stop of the whole line. */
function columnsAfter(state: EditorState, bars: string, text: string): number {
  return columnsOf(bars + text, state.tabSize) - columnsOf(bars, state.tabSize)
}

/** The column where an item's text starts on its first line: after its indent, marker and spaces. */
function contentColumn(state: EditorState, { bars, text }: ItemLine): number {
  const marker = /^[ \t]*([-*+]|\d{1,9}[.)])[ \t]*/.exec(text)?.[0] ?? ''
  return columnsAfter(state, bars, marker)
}

/**
 * The change that takes `columns` columns off the end of a line's leading whitespace `lead`.
 * Working from the end keeps every tab stop before it in place; a tab wider than what is left to
 * take leaves the spaces that remain of it.
 */
function trimLead(
  state: EditorState,
  { from, bars }: ItemLine,
  lead: string,
  columns: number,
): ChangeSpec | null {
  let start = lead.length
  let left = columns
  let rest = ''
  while (left > 0 && start > 0) {
    const width =
      columnsAfter(state, bars, lead.slice(0, start)) -
      columnsAfter(state, bars, lead.slice(0, start - 1))
    start--
    if (width > left) rest = ' '.repeat(width - left)
    left -= Math.min(width, left)
  }
  return start < lead.length ? { from: from + start, to: from + lead.length, insert: rest } : null
}

/**
 * Changes that shift every non-blank line of an item (children included) by `delta` columns.
 * Spaces go after a line's own whitespace, where each is one column; a space before a tab would
 * vanish into its tab stop. A tab goes at the start of a line, where it is one full tab stop and
 * the tabs after it keep their width. Out, the columns come off the end of the whitespace.
 * Behind a quote bar the first tab is narrower, so a line where a tab is not `delta` columns wide
 * takes spaces instead, and so does a line of spaces, where moving back out would leave the tab.
 * With `body`, only the lines after the first move, and of those the ones at that column or further.
 */
function shiftItem(
  state: EditorState,
  item: SyntaxNode,
  delta: number,
  { withTab = false, body }: { withTab?: boolean; body?: number } = {},
): ChangeSpec[] {
  if (delta === 0) return []
  const changes: ChangeSpec[] = []
  const first = state.doc.lineAt(item.from).number
  const last = state.doc.lineAt(Math.max(item.from, item.to - 1)).number
  const code = codeIndents(state, item)
  for (let n = body === undefined ? first : first + 1; n <= last; n++) {
    const line = itemLine(state, item, n)
    if (line === null || line.text.trim() === '') continue
    const { from, bars, gap } = line
    if (body !== undefined && columnsAfter(state, bars, line.lead) < body) continue
    const fence = code.get(n)
    const lead =
      fence === undefined ? line.lead : prefixWithin(bars, line.lead, fence, state.tabSize)
    if (delta > 0) {
      const tabFits =
        tabWidth(state, bars, lead) === delta && (bars === '' || !lead.startsWith(' '))
      if (withTab && tabFits) changes.push({ from, insert: gap + '\t' })
      else changes.push({ from: from + lead.length, insert: gap + ' '.repeat(delta) })
    } else {
      const change = trimLead(state, line, lead, -delta)
      if (change !== null) changes.push(change)
    }
  }
  return changes
}

/** How far a tab put right after `bars` moves what follows `lead`. */
function tabWidth(state: EditorState, bars: string, lead: string): number {
  return columnsAfter(state, bars, '\t' + lead) - columnsAfter(state, bars, lead)
}

/**
 * The code lines of the fenced blocks in an item, each with its fence's indent in columns.
 * Whitespace past that indent is the code's own, so a shift works only within the fence's indent.
 */
function codeIndents(state: EditorState, item: SyntaxNode): Map<number, number> {
  const lines = new Map<number, number>()
  treeAt(state, item.to).iterate({
    from: item.from,
    to: item.to,
    enter: (node) => {
      if (node.name !== 'FencedCode') return
      const open = state.doc.lineAt(node.from)
      const close = state.doc.lineAt(Math.max(node.from, node.to - 1))
      const opening = itemLine(state, item, open.number)
      const closing = itemLine(state, item, close.number)?.text ?? ''
      const column = opening === null ? 0 : columnsAfter(state, opening.bars, opening.lead)
      const closed = close.number > open.number && /^[ \t]*(`{3,}|~{3,})[ \t]*$/.test(closing)
      const end = closed ? close.number - 1 : close.number
      for (let n = open.number + 1; n <= end; n++) lines.set(n, column)
      return false
    },
  })
  return lines
}

/** The item before `item` in its list, or null. The quote bars between them are nodes too. */
function previousItem(item: SyntaxNode): SyntaxNode | null {
  let node = item.prevSibling
  while (node?.name === 'QuoteMark') node = node.prevSibling
  return node?.name === 'ListItem' ? node : null
}

/** The item after `item` in its list, or null. */
function nextItem(item: SyntaxNode): SyntaxNode | null {
  let node = item.nextSibling
  while (node?.name === 'QuoteMark') node = node.nextSibling
  return node?.name === 'ListItem' ? node : null
}

/** The marker of a numbered item. */
interface NumberMark {
  readonly from: number
  readonly digits: string
  readonly value: number
  /** `.` or `)`. Items with another one are another list. */
  readonly end: string
}

function numberOf(state: EditorState, item: SyntaxNode): NumberMark | null {
  const mark = item.getChild('ListMark')
  if (mark === null) return null
  const found = /^(\d{1,9})([.)])$/.exec(state.doc.sliceString(mark.from, mark.to))
  const [, digits, end] = found ?? []
  if (digits === undefined || end === undefined) return null
  return { from: mark.from, digits, value: Number(digits), end }
}

/** Where the text of a numbered item starts, and the first column of the lines under it, if any. */
interface Body {
  readonly text: number
  readonly column: number | null
  readonly tabs: boolean
}

/** The `Body` of an item as if its number were written `digits`. */
function bodyOf(state: EditorState, item: SyntaxNode, mark: NumberMark, digits: string): Body {
  const start = firstLine(state, item)
  if (start === null) return { text: 0, column: null, tabs: false }
  const textAt = (number: string): number => {
    const before = start.text.slice(0, mark.from - start.from) + number + mark.end
    const blanks = leadOf(start.text.slice(mark.from + mark.digits.length + 1 - start.from))
    return columnsAfter(state, start.bars, before + (blanks === '' ? ' ' : blanks))
  }
  const own = textAt(mark.digits)
  let column: number | null = null
  let tabs = false
  const last = state.doc.lineAt(Math.max(item.from, item.to - 1)).number
  for (let n = state.doc.lineAt(item.from).number + 1; n <= last; n++) {
    const line = itemLine(state, item, n)
    if (line === null || line.text.trim() === '') continue
    const at = columnsAfter(state, line.bars, line.lead)
    // A line short of the text only continues a paragraph, wherever it stands.
    if (at < own) continue
    if (line.lead.includes('\t')) tabs = true
    if (column === null || at < column) column = at
  }
  return { text: textAt(digits), column, tabs }
}

interface NumberedItem {
  readonly node: SyntaxNode
  readonly mark: NumberMark
}

/** The items of the numbered list `item` is in, or none when it has no number. */
function numberedList(state: EditorState, item: SyntaxNode): NumberedItem[] {
  const own = numberOf(state, item)
  if (own === null) return []
  const read = (node: SyntaxNode | null): NumberedItem | null => {
    const mark = node === null ? null : numberOf(state, node)
    return node !== null && mark?.end === own.end ? { node, mark } : null
  }
  const all: NumberedItem[] = []
  let first = item
  for (let one = read(previousItem(item)); one; one = read(previousItem(one.node))) first = one.node
  for (let one = read(first); one; one = read(nextItem(one.node))) all.push(one)
  return all
}

/** Whether a list puts lines further in than an item's text. Read once, when first asked. */
function indentsWide(state: EditorState, list: readonly NumberedItem[]): () => boolean {
  let wide: boolean | undefined
  return () =>
    (wide ??= list.some(({ node, mark }) => {
      const body = bodyOf(state, node, mark, mark.digits)
      return body.column !== null && body.column > body.text
    }))
}

/**
 * The changes to the lines under `item` when its number is written as `digits`. With more or fewer
 * of them its text moves, and the lines follow where they must to stay nested. They also follow back
 * to the text of a shorter number, unless they are indented with tabs or the list indents `wide` of
 * its text.
 */
function followNumber(
  state: EditorState,
  item: SyntaxNode,
  mark: NumberMark,
  digits: string,
  wide: () => boolean,
): ChangeSpec[] {
  if (digits.length === mark.digits.length) return []
  const before = bodyOf(state, item, mark, mark.digits)
  const { text, column, tabs } = bodyOf(state, item, mark, digits)
  if (column === null) return []
  let delta = 0
  if (column < text) delta = text - column
  // Four columns past the text would be code.
  else if (column > text + 3) delta = text + 3 - column
  if (text < before.text && column === before.text && !tabs && !wide()) delta = text - column
  return shiftItem(state, item, delta, { body: before.text })
}

/**
 * Changes that make the numbers count on from the item before `item`, or from 1 when `item` is the
 * first of its list, down to the end of the list. A list that has one number for every item keeps
 * it; `moved` leaves `item` out of that question, as its number comes from another list.
 */
function countOn(state: EditorState, item: SyntaxNode, moved: boolean): ChangeSpec[] {
  const all = numberedList(state, item)
  const at = all.findIndex(({ node }) => node.from === item.from)
  const before = all[at - 1]?.mark.value
  const [one, two] = moved ? all.filter((_, n) => n !== at) : all
  const same = one !== undefined && one.mark.value === two?.mark.value
  const wide = indentsWide(state, all)
  const changes: ChangeSpec[] = []
  let value = before === undefined ? 1 : same ? before : before + 1
  for (const { node, mark } of same ? all.slice(at, at + 1) : all.slice(at)) {
    // A marker has at most nine digits.
    if (value > 999_999_999) break
    if (mark.value !== value) {
      const digits = String(value)
      changes.push(
        { from: mark.from, to: mark.from + mark.digits.length, insert: digits },
        ...followNumber(state, node, mark, digits, wide),
      )
    }
    value++
  }
  return changes
}

/**
 * The change of a Tab or Shift+Tab with the numbers put right: `move` shifts the item on line `n`,
 * and then the list it joined counts on from it, and so does the list of the item `others` picks,
 * which lost or gained items by the move. The numbers are read after the move, since that decides
 * which items belong together. When the document is too long to parse in time, only `move` is made.
 */
function moveAndCount(
  state: EditorState,
  item: SyntaxNode,
  move: ChangeSpec[],
  others: (after: EditorState, moved: SyntaxNode) => SyntaxNode | null,
): ChangeSet {
  const moved = state.changes(move)
  const mark = numberOf(state, item)
  if (mark === null) return moved
  let changes = moved
  let after = state.update({ changes: moved }).state
  const n = state.doc.lineAt(item.from).number
  const apply = (specs: ChangeSpec[]): void => {
    const next = after.changes(specs)
    changes = changes.compose(next)
    after = after.update({ changes: next }).state
  }
  const found = (): SyntaxNode | null =>
    ensureSyntaxTree(after, after.doc.length, 100) === null
      ? null
      : itemOnLine(after, after.doc.line(n).from)
  let node = found()
  if (node === null) {
    // Right under a paragraph only a list that starts at 1 is a list.
    const from = moved.mapPos(mark.from, 1)
    apply([{ from, to: from + mark.digits.length, insert: '1' }])
    node = found()
    if (node === null) return moved
  }
  apply(countOn(after, node, true))
  node = found()
  const other = node === null ? null : others(after, node)
  if (other !== null) apply(countOn(after, other, false))
  return changes
}

/** The last item of the list nested in `item`, or null when it has none. */
function lastChildItem(item: SyntaxNode): SyntaxNode | null {
  for (let child = item.lastChild; child; child = child.prevSibling) {
    if (child.name !== 'BulletList' && child.name !== 'OrderedList') continue
    for (let last = child.lastChild; last; last = last.prevSibling) {
      if (last.name === 'ListItem') return last
    }
  }
  return null
}

/** The start of `lead` that spans exactly `columns` columns, or null when none does. */
function sameColumns(lead: string, columns: number, tabSize: number): string | null {
  const start = prefixWithin('', lead, columns, tabSize)
  return columns > 0 && columnsOf(start, tabSize) === columns ? start : null
}

/** The longest start of `lead`, which follows `bars`, that spans at most `columns` columns. */
function prefixWithin(bars: string, lead: string, columns: number, tabSize: number): string {
  const limit = columnsOf(bars, tabSize) + columns
  let end = 0
  while (end < lead.length && columnsOf(bars + lead.slice(0, end + 1), tabSize) <= limit) end++
  return lead.slice(0, end)
}

/**
 * Tab: nests the item under the one before it, so its marker lines up with that item's text. Under
 * an item indented with tabs, an item of tabs alone moves by one tab when that lands within the
 * text's first tab stop (`100. ` is wider than a tab); every other case moves by spaces.
 */
export const indentListItem: StateCommand = ({ state, dispatch }) => {
  const item = itemOnLine(state, state.selection.main.head)
  if (item === null) return false
  if (state.readOnly) return true
  const previous = previousItem(item)
  // The first item of a list has nothing to nest under; the key is still taken.
  if (previous === null) return true
  // Joining a list that has items already, the item lines up with the one just above it.
  const sibling = lastChildItem(previous)
  const line = firstLine(state, item)
  const above = firstLine(state, sibling ?? previous)
  if (line === null || above === null) return true
  const own = line.lead
  const column = columnsAfter(state, line.bars, own)
  const tab = tabWidth(state, line.bars, own)
  const tabs = above.lead.includes('\t') && !own.includes(' ')
  let target: number
  let withTab: boolean
  if (sibling === null) {
    target = contentColumn(state, above)
    const reach = column + tab
    withTab = tabs && reach >= target && reach < target + 4
  } else {
    target = columnsAfter(state, above.bars, above.lead)
    withTab = tabs && target - column === tab
  }
  if (target <= column) return true
  const changes = shiftItem(state, item, withTab ? tab : target - column, { withTab })
  if (
    sibling !== null &&
    above.lead !== own &&
    columnsAfter(state, line.bars, above.lead) === target
  ) {
    // The item's own line takes the sibling's whitespace as written; the lines under it shift.
    changes[0] = {
      from: line.from,
      to: line.from + own.length,
      insert: line.gap + above.lead,
    }
  }
  dispatch(
    state.update({
      // The items after it in the list it leaves now follow its new parent.
      changes: moveAndCount(state, item, changes, (after, moved) => {
        const parent = parentItem(moved)
        const next = parent === null ? null : nextItem(parent)
        if (parent === null || next === null) return null
        const sameEnd = numberOf(after, parent)?.end === numberOf(after, next)?.end
        return sameEnd ? next : null
      }),
      scrollIntoView: true,
      userEvent: 'input.indent',
    }),
  )
  return true
}

/**
 * Shift+Tab: moves a nested item out to the level of the item it is nested in. The items after it
 * stay where they are, which makes them its children.
 */
export const outdentListItem: StateCommand = ({ state, dispatch }) => {
  const item = itemOnLine(state, state.selection.main.head)
  if (item === null) return false
  if (state.readOnly) return true
  const parent = parentItem(item)
  if (parent === null) return true
  const line = firstLine(state, item)
  const outer = firstLine(state, parent)
  if (line === null || outer === null) return true
  const delta =
    columnsAfter(state, outer.bars, outer.lead) - columnsAfter(state, line.bars, line.lead)
  if (delta >= 0) return true
  const changes = shiftItem(state, item, delta)
  const adopted = nextItem(item)
  // Under a marker wider than the one they were under, they have to move in to reach its text.
  const short = contentColumn(state, line) + delta - columnsAfter(state, line.bars, line.lead)
  if (short > 0) {
    for (let node = adopted; node !== null; node = nextItem(node)) {
      changes.push(...shiftItem(state, node, short))
    }
  }
  dispatch(
    state.update({
      changes: moveAndCount(state, item, changes, (after) =>
        adopted === null
          ? null
          : itemOnLine(after, after.doc.line(state.doc.lineAt(adopted.from).number).from),
      ),
      scrollIntoView: true,
      userEvent: 'delete.dedent',
    }),
  )
  return true
}

/**
 * The end offsets (relative to `line.from`) of every `QuoteMark` on `line` when the line holds
 * nothing besides quote markers and whitespace; otherwise null. Uses the syntax tree so `>` inside
 * a fenced or indented code block is never matched.
 */
function emptyQuoteMarks(
  state: EditorState,
  line: { readonly from: number; readonly to: number; readonly text: string },
): number[] | null {
  const marks: number[] = []
  treeAt(state, line.to).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name === 'QuoteMark' && node.from >= line.from && node.to <= line.to) {
        marks.push(node.to - line.from)
      }
    },
  })
  if (marks.length === 0) return null
  const last = marks.at(-1) ?? 0
  if (line.text.slice(last).trim() !== '') return null
  return marks
}

/**
 * Enter. On an empty item (only its marker, perhaps a task box) with the caret at its end: a nested
 * item steps out one level, a top-level item ends the list, leaving a blank line after the list so
 * what is typed next is a paragraph and not part of the last item. On an empty blockquote line, a
 * nested quote steps out one level and a single-level quote exits with a blank line after non-blank
 * quote text (ISC-1694, ISC-1695). Anywhere else in a list or quote, CodeMirror's own continuation.
 */
export const continueList: StateCommand = (target) => {
  const { state, dispatch } = target
  const range = state.selection.main
  if (state.selection.ranges.length === 1 && range.empty) {
    const line = state.doc.lineAt(range.head)
    const item =
      range.head === line.to && EMPTY_ITEM.test(line.text) ? itemOnLine(state, line.from) : null
    if (item !== null) {
      if (state.readOnly) return true
      if (parentItem(item) !== null) return outdentListItem(target)
      const previous = line.number > 1 ? state.doc.line(line.number - 1) : null
      // A blank line between the list and the caret ends the list for the parser too.
      const insert = previous !== null && previous.text.trim() !== '' ? '\n' : ''
      dispatch(
        state.update({
          changes: { from: line.from, to: line.to, insert },
          selection: EditorSelection.cursor(line.from + insert.length),
          scrollIntoView: true,
          userEvent: 'input',
        }),
      )
      return true
    }
    if (range.head === line.to) {
      const quoteMarks = emptyQuoteMarks(state, line)
      if (quoteMarks !== null) {
        if (state.readOnly) return true
        const prev = line.number > 1 ? state.doc.line(line.number - 1) : null
        const prevMarks = prev === null ? null : emptyQuoteMarks(state, prev)
        const prevAbove = prev !== null && prev.number > 1 ? state.doc.line(prev.number - 1) : null
        const collapsePrev =
          prev !== null &&
          prevMarks !== null &&
          prevMarks.length === quoteMarks.length &&
          prevAbove !== null &&
          prevAbove.text.trim() !== ''
        const from = collapsePrev ? prev.from : line.from
        const needsBlank = collapsePrev || (prev !== null && prev.text.trim() !== '')
        let insert: string
        if (quoteMarks.length >= 2) {
          const outer = line.text.slice(0, quoteMarks[quoteMarks.length - 2] ?? 0)
          // A blank outer-quote line ends the inner blockquote in CommonMark so text typed next is
          // not lazily swallowed back into the inner quote.
          insert = needsBlank ? `${outer}\n${outer} ` : `${outer} `
        } else {
          insert = needsBlank ? '\n' : ''
        }
        dispatch(
          state.update({
            changes: { from, to: line.to, insert },
            selection: EditorSelection.cursor(from + insert.length),
            scrollIntoView: true,
            userEvent: 'input',
          }),
        )
        return true
      }
    }
  }
  if (autoCloseFence(target)) return true
  return continueMarkup(target)
}

/**
 * CodeMirror's continuation, with the new item's indent put right. Run as is, it turns leading
 * spaces into tabs under the editor's tab indent unit, and it counts a tab as one column when it
 * builds the next line's indent, so a nested list drifts a space on every Enter (issue #28). It runs
 * here with a space indent unit instead, and a new item then gets the exact leading whitespace of
 * the item the caret was in, of which it is the next sibling. The lines under an item whose number
 * gets wider, as from 9 to 10, move along to stay nested.
 */
const continueMarkup: StateCommand = ({ state, dispatch }) => {
  const spaced = state.update({
    effects: StateEffect.appendConfig.of(Prec.highest(indentUnit.of('  '))),
  }).state
  let made: Transaction | null = null
  const run = insertNewlineContinueMarkup({
    state: spaced,
    dispatch: (tr) => {
      made = tr
    },
  })
  if (!run || made === null) return run
  const tr: Transaction = made
  const changes: ChangeSpec[] = []
  const line = tr.newDoc.lineAt(tr.newSelection.main.head)
  const written = leadOf(line.text)
  const marked = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(line.text)
  // A new item takes its sibling's whitespace; a line under an item takes the same columns from the
  // whitespace of the line the caret was on, so its tabs stay tabs.
  const lead = marked
    ? itemLead(state, state.selection.main.head)
    : sameColumns(
        leadOf(state.doc.lineAt(state.selection.main.head).text),
        columnsOf(written, state.tabSize),
        state.tabSize,
      )
  if (lead !== null && lead !== written) {
    changes.push({ from: line.from, to: line.from + written.length, insert: lead })
  }
  const under = state.changes(underNewNumbers(state, tr, line.text))
  const fixed = ChangeSet.of(changes, tr.newDoc.length)
  dispatch(
    state.update(
      { changes: tr.changes, selection: tr.newSelection, scrollIntoView: true, userEvent: 'input' },
      { changes: fixed, sequential: true },
      { changes: under.map(tr.changes.compose(fixed)), sequential: true },
    ),
  )
  return true
}

/**
 * The changes that keep lines nested under the numbers a new item brings, in positions of `state`:
 * `made` wrote the line `added` and counted on the items after it. The lines after the caret go
 * from the item it was in to the new one.
 */
function underNewNumbers(state: EditorState, made: Transaction, added: string): ChangeSpec[] {
  const head = state.selection.main.head
  const item = itemOf(treeAt(state, head).resolveInner(head, -1))
  if (item === null) return []
  const list = numberedList(state, item)
  const wide = indentsWide(state, list)
  const changes: ChangeSpec[] = []
  for (const { node, mark } of list) {
    if (node.from < item.from) continue
    if (node.from > item.from) {
      const at = made.changes.mapPos(mark.from, -1)
      const digits = /^\d{1,9}(?=[.)])/.exec(made.newDoc.sliceString(at, at + 10))?.[0]
      if (digits !== undefined) changes.push(...followNumber(state, node, mark, digits, wide))
      continue
    }
    const digits = /^(?:[ \t]*>)*[ \t]*(\d{1,9})[.)](?:[ \t]|$)/.exec(added)?.[1]
    if (digits === undefined) continue
    const under = followNumber(state, node, mark, digits, wide)
    changes.push(...under.filter((change) => 'from' in change && change.from > head))
  }
  return changes
}

/**
 * The whitespace before the marker of the innermost item holding `pos`, or null when something
 * other than whitespace comes first, such as a quote bar or the marker of an outer item.
 */
function itemLead(state: EditorState, pos: number): string | null {
  for (
    let node: SyntaxNode | null = treeAt(state, pos).resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (node.name === 'ListItem') {
      // The node can start at a tab stop inside the whitespace, so the marker is found by text.
      const line = state.doc.lineAt(node.from)
      const before = line.text.slice(0, node.from - line.from)
      return /^[ \t]*$/.test(before) ? leadOf(line.text) : null
    }
  }
  return null
}

/**
 * Renumbers the ordered list containing the item starting on `lineNumber`, from that item down.
 * Exported so structural list moves reuse the same numbering rules (ISC-1717).
 */
export function renumberListAt(state: EditorState, lineNumber: number): ChangeSpec[] {
  if (lineNumber < 1 || lineNumber > state.doc.lines) return []
  const item = itemOnLine(state, state.doc.line(lineNumber).from)
  if (item === null || numberOf(state, item) === null) return []
  return countOn(state, item, false)
}

/** The list keys, above CodeMirror's Markdown keymap. Only for documents with the parser. */
export function listEditing(): Extension {
  return Prec.highest(
    keymap.of([
      { key: 'Enter', run: continueList },
      { key: 'Tab', run: indentListItem },
      { key: 'Shift-Tab', run: outdentListItem },
    ]),
  )
}
