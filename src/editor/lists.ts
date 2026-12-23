import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, indentUnit, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  Prec,
  StateEffect,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type StateCommand,
  type Transaction,
} from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { columnsOf } from './livePreview/listLayout'

/**
 * List editing: Enter continues a list (CodeMirror's `insertNewlineContinueMarkup`, which also
 * turns `- [x]` into a fresh `- [ ]`), Enter on an empty item ends the list or steps out one level,
 * and Tab and Shift+Tab move an item, with everything nested under it, one level in or out.
 * Outside a list they fall through to the editor's own Tab keys (`create.ts`).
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
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0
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

/** Columns of leading whitespace on the line of `pos`, a tab reaching the next tab stop. */
function indentOf(state: EditorState, pos: number): number {
  return columnsOf(leadOf(state.doc.lineAt(pos).text), state.tabSize)
}

/** The column where an item's text starts on its first line: after its indent, marker and spaces. */
function contentColumn(state: EditorState, item: SyntaxNode): number {
  const text = state.doc.lineAt(item.from).text
  return columnsOf(/^[ \t]*([-*+]|\d{1,9}[.)])[ \t]*/.exec(text)?.[0] ?? '', state.tabSize)
}

/**
 * The change that takes `columns` columns off the end of a line's leading whitespace `lead`.
 * Working from the end keeps every tab stop before it in place; a tab wider than what is left to
 * take leaves the spaces that remain of it.
 */
function trimLead(
  state: EditorState,
  from: number,
  lead: string,
  columns: number,
): ChangeSpec | null {
  let start = lead.length
  let left = columns
  let rest = ''
  while (left > 0 && start > 0) {
    const width =
      columnsOf(lead.slice(0, start), state.tabSize) -
      columnsOf(lead.slice(0, start - 1), state.tabSize)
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
 */
function shiftItem(
  state: EditorState,
  item: SyntaxNode,
  delta: number,
  withTab = false,
): ChangeSpec[] {
  const changes: ChangeSpec[] = []
  const first = state.doc.lineAt(item.from).number
  const last = state.doc.lineAt(Math.max(item.from, item.to - 1)).number
  const code = codeIndents(state, item)
  for (let n = first; n <= last; n++) {
    const line = state.doc.line(n)
    if (line.text.trim() === '') continue
    const fence = code.get(n)
    const lead =
      fence === undefined
        ? leadOf(line.text)
        : prefixWithin(leadOf(line.text), fence, state.tabSize)
    if (delta > 0) {
      if (withTab) changes.push({ from: line.from, insert: '\t' })
      else changes.push({ from: line.from + lead.length, insert: ' '.repeat(delta) })
    } else {
      const change = trimLead(state, line.from, lead, -delta)
      if (change !== null) changes.push(change)
    }
  }
  return changes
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
      const lead = leadOf(open.text)
      const column = columnsOf(lead, state.tabSize)
      const closed = close.number > open.number && /^[ \t]*(`{3,}|~{3,})[ \t]*$/.test(close.text)
      const end = closed ? close.number - 1 : close.number
      for (let n = open.number + 1; n <= end; n++) lines.set(n, column)
      return false
    },
  })
  return lines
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
  const start = prefixWithin(lead, columns, tabSize)
  return columns > 0 && columnsOf(start, tabSize) === columns ? start : null
}

/** The longest start of `lead` that spans at most `columns` columns. */
function prefixWithin(lead: string, columns: number, tabSize: number): string {
  let end = 0
  while (end < lead.length && columnsOf(lead.slice(0, end + 1), tabSize) <= columns) end++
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
  const previous = item.prevSibling
  // The first item of a list has nothing to nest under; the key is still taken.
  if (previous?.name !== 'ListItem') return true
  // Joining a list that has items already, the item lines up with the one just above it.
  const sibling = lastChildItem(previous)
  const own = leadOf(state.doc.lineAt(item.from).text)
  const column = indentOf(state, item.from)
  let target: number
  let withTab: boolean
  let lead: string | undefined
  if (sibling === null) {
    target = contentColumn(state, previous)
    const reach = column + state.tabSize
    withTab =
      leadOf(state.doc.lineAt(previous.from).text).includes('\t') &&
      !own.includes(' ') &&
      reach >= target &&
      reach < target + 4
  } else {
    lead = leadOf(state.doc.lineAt(sibling.from).text)
    target = columnsOf(lead, state.tabSize)
    withTab = lead.includes('\t') && !own.includes(' ') && target - column === state.tabSize
  }
  const delta = target - column
  if (delta <= 0) return true
  const changes = shiftItem(state, item, delta, withTab)
  if (lead !== undefined && lead !== own) {
    // The item's own line takes the sibling's whitespace as written; the lines under it shift.
    const line = state.doc.lineAt(item.from)
    changes[0] = { from: line.from, to: line.from + own.length, insert: lead }
  }
  dispatch(
    state.update({
      changes,
      scrollIntoView: true,
      userEvent: 'input.indent',
    }),
  )
  return true
}

/** Shift+Tab: moves a nested item out to the level of the item it is nested in. */
export const outdentListItem: StateCommand = ({ state, dispatch }) => {
  const item = itemOnLine(state, state.selection.main.head)
  if (item === null) return false
  if (state.readOnly) return true
  const parent = parentItem(item)
  if (parent === null) return true
  const delta = indentOf(state, parent.from) - indentOf(state, item.from)
  if (delta >= 0) return true
  dispatch(
    state.update({
      changes: shiftItem(state, item, delta),
      scrollIntoView: true,
      userEvent: 'delete.dedent',
    }),
  )
  return true
}

/**
 * Enter. On an empty item (only its marker, perhaps a task box) with the caret at its end: a nested
 * item steps out one level, a top-level item ends the list, leaving a blank line after the list so
 * what is typed next is a paragraph and not part of the last item. Anywhere else in a list,
 * CodeMirror's own continuation.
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
  }
  return continueMarkup(target)
}

/**
 * CodeMirror's continuation, with the new item's indent put right. Run as is, it turns leading
 * spaces into tabs under the editor's tab indent unit, and it counts a tab as one column when it
 * builds the next line's indent, so a nested list drifts a space on every Enter (issue #28). It runs
 * here with a space indent unit instead, and a new item then gets the exact leading whitespace of
 * the item the caret was in, of which it is the next sibling.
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
  dispatch(
    state.update(
      { changes: tr.changes, selection: tr.newSelection, scrollIntoView: true, userEvent: 'input' },
      { changes, sequential: true },
    ),
  )
  return true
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
