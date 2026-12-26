import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  Prec,
  type EditorState,
  type Extension,
  type StateCommand,
} from '@codemirror/state'
import { keymap } from '@codemirror/view'

/**
 * Tab / Shift+Tab cell navigation inside revealed GFM tables (ISC-1711 to ISC-1715).
 * Moves only the selection — never writes or reformats a single byte of the document.
 */

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

interface CellSpan {
  readonly rawFrom: number
  readonly rawTo: number
  readonly selFrom: number
  readonly selTo: number
}

/** Finds the enclosing GFM `Table` node at `pos` (outside code blocks), or null. */
function tableAt(state: EditorState, pos: number): SyntaxNode | null {
  const tree = ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state)
  for (const bias of [1, -1] as const) {
    let found: SyntaxNode | null = null
    for (let node: SyntaxNode | null = tree.resolveInner(pos, bias); node; node = node.parent) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return null
      if (node.name === 'Table' && found === null) found = node
    }
    if (found !== null) return found
  }
  return null
}

/**
 * Finds the unescaped `|` separator offsets (relative to `text`) on one table row line.
 * Per GFM §4.10, `\|` escapes a pipe everywhere in a table row (including inside inline code),
 * while `\\|` is an escaped backslash followed by a real cell separator.
 */
function rowPipes(text: string): number[] {
  const pipes: number[] = []
  let i = 0
  while (i < text.length) {
    const ch = text.charCodeAt(i)
    if (ch === 92 /* \ */) {
      i += 2
      continue
    }
    if (ch === 124 /* | */) pipes.push(i)
    i++
  }
  return pipes
}

/** Splits one row line into document-offset cell spans. */
function rowCells(lineFrom: number, text: string, expectedCols: number | null): CellSpan[] {
  const lead = /^[ \t]*/.exec(text)?.[0].length ?? 0
  let trail = text.length
  while (trail > lead && (text.charCodeAt(trail - 1) === 32 || text.charCodeAt(trail - 1) === 9)) {
    trail--
  }
  const pipes = rowPipes(text)
  if (pipes.length === 0) return []

  const firstPipe = pipes[0]
  const lastPipe = pipes.at(-1)
  const startsWithPipe = firstPipe === lead
  const endsWithPipe = lastPipe === trail - 1 && pipes.length > (startsWithPipe ? 1 : 0)

  let startIdx = 0
  let endIdx = pipes.length
  let contentFrom = lead
  let contentTo = text.length
  let remaining = pipes.length

  if (startsWithPipe && (expectedCols === null || remaining - 1 >= expectedCols - 1)) {
    startIdx = 1
    contentFrom = (firstPipe ?? lead) + 1
    remaining--
  }
  if (endsWithPipe && (expectedCols === null || remaining - 1 >= expectedCols - 1)) {
    endIdx = pipes.length - 1
    contentTo = lastPipe ?? text.length
  }

  const cuts: number[] = [contentFrom]
  for (let k = startIdx; k < endIdx; k++) {
    const p = pipes[k]
    if (p !== undefined) cuts.push(p)
  }
  cuts.push(contentTo)

  const cells: CellSpan[] = []
  for (let k = 0; k < cuts.length - 1; k++) {
    const segStart = k === 0 ? (cuts[0] ?? 0) : (cuts[k] ?? 0) + 1
    const segEnd = cuts[k + 1] ?? segStart
    const rawFrom = lineFrom + segStart
    const rawTo = lineFrom + Math.max(segStart, segEnd)
    const raw = text.slice(segStart, Math.max(segStart, segEnd))
    const trimLead = /^[ \t]*/.exec(raw)?.[0].length ?? 0
    const trimEnd = /[ \t]*$/.exec(raw)?.[0].length ?? 0
    const innerFrom = rawFrom + trimLead
    const innerTo = rawTo - trimEnd
    if (innerFrom < innerTo) {
      cells.push({ rawFrom, rawTo, selFrom: innerFrom, selTo: innerTo })
    } else {
      const caret = Math.min(rawTo, rawFrom + 1)
      cells.push({ rawFrom, rawTo, selFrom: caret, selTo: caret })
    }
  }
  return cells
}

/** Collects every navigable cell of `table` in order, skipping the delimiter row. */
function tableCells(state: EditorState, table: SyntaxNode): CellSpan[] {
  const firstLine = state.doc.lineAt(table.from).number
  const lastLine = state.doc.lineAt(Math.max(table.from, table.to - 1)).number
  const delimiterLine = firstLine + 1
  const expectedCols =
    delimiterLine <= lastLine
      ? rowCells(state.doc.line(delimiterLine).from, state.doc.line(delimiterLine).text, null)
          .length
      : null
  const cells: CellSpan[] = []
  for (let n = firstLine; n <= lastLine; n++) {
    if (n === delimiterLine) continue
    const line = state.doc.line(n)
    cells.push(...rowCells(line.from, line.text, expectedCols))
  }
  return cells
}

function navigateTable(
  state: EditorState,
  direction: 'next' | 'prev',
): EditorSelection | null | 'stay' {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const range = state.selection.main
  const table = tableAt(state, range.head)
  if (table === null) return null
  const cells = tableCells(state, table)
  if (cells.length === 0) return 'stay'

  const current = cells.findIndex((c) => c.rawFrom <= range.from && range.to <= c.rawTo)
  let target: number
  if (current !== -1) {
    target = direction === 'next' ? current + 1 : current - 1
  } else if (direction === 'next') {
    target = cells.findIndex((c) => c.rawFrom >= range.to)
  } else {
    target = -1
    for (let i = cells.length - 1; i >= 0; i--) {
      if ((cells[i]?.rawTo ?? 0) <= range.from) {
        target = i
        break
      }
    }
  }

  if (target < 0 || target >= cells.length) return 'stay'
  const dest = cells[target]
  if (dest === undefined) return 'stay'
  return EditorSelection.single(dest.selFrom, dest.selTo)
}

export const nextTableCell: StateCommand = ({ state, dispatch }) => {
  const result = navigateTable(state, 'next')
  if (result === null) return false
  if (result !== 'stay') {
    dispatch(state.update({ selection: result, scrollIntoView: true, userEvent: 'select' }))
  }
  return true
}

export const prevTableCell: StateCommand = ({ state, dispatch }) => {
  const result = navigateTable(state, 'prev')
  if (result === null) return false
  if (result !== 'stay') {
    dispatch(state.update({ selection: result, scrollIntoView: true, userEvent: 'select' }))
  }
  return true
}

/** Tab and Shift+Tab inside GFM tables, above list and plain Tab keys. */
export function tableNav(): Extension {
  return Prec.highest(
    keymap.of([
      { key: 'Tab', run: nextTableCell },
      { key: 'Shift-Tab', run: prevTableCell },
    ]),
  )
}
