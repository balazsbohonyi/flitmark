import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  ChangeSet,
  EditorSelection,
  Prec,
  type EditorState,
  type Extension,
  type StateCommand,
} from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { renumberListAt } from './lists'

/**
 * Smart Alt+Up / Alt+Down structural movement (ISC-1717 to ISC-1720):
 * - On a list item's first line, moves the item together with all nested children past the adjacent
 *   sibling item and renumbers ordered lists cleanly.
 * - On an ATX heading, moves the heading together with its full section (down to the next heading
 *   of equal or higher level) past the adjacent sibling section, stopping at parent boundaries.
 * - Everywhere else (paragraphs, multi-line selections, plain source, read-only), falls through to
 *   CodeMirror's normal line move.
 */

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

const ATX = /^( {0,3})(#{1,6})(?:[ \t]+|$)/

function treeAt(state: EditorState, pos: number) {
  return ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state)
}

function inCodeLine(state: EditorState, lineNumber: number): boolean {
  const line = state.doc.line(lineNumber)
  const firstNonSpace = line.from + (line.text.length - line.text.trimStart().length)
  const tree = treeAt(state, line.to)
  for (const at of firstNonSpace === line.from ? [line.from] : [line.from, firstNonSpace]) {
    for (let node: SyntaxNode | null = tree.resolveInner(at, 1); node; node = node.parent) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
    }
  }
  return false
}

function itemOnLine(state: EditorState, lineNumber: number): SyntaxNode | null {
  const line = state.doc.line(lineNumber)
  const indent = /^(?:[ \t]*>)*\s*/.exec(line.text)?.[0].length ?? 0
  const tree = treeAt(state, line.to)
  let found: SyntaxNode | null = null
  for (
    let node: SyntaxNode | null = tree.resolveInner(line.from + indent, 1);
    node;
    node = node.parent
  ) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return null
    if (node.name === 'ListItem' && found === null) {
      if (state.doc.lineAt(node.from).number === line.number) found = node
    }
  }
  return found
}

function siblingItem(item: SyntaxNode, direction: 'up' | 'down'): SyntaxNode | null {
  let node = direction === 'up' ? item.prevSibling : item.nextSibling
  while (node?.name === 'QuoteMark') {
    node = direction === 'up' ? node.prevSibling : node.nextSibling
  }
  return node?.name === 'ListItem' ? node : null
}

function headingLevel(state: EditorState, lineNumber: number): number | null {
  if (inCodeLine(state, lineNumber)) return null
  const match = ATX.exec(state.doc.line(lineNumber).text)
  return match?.[2] === undefined ? null : match[2].length
}

/**
 * Builds the ChangeSet and mapped selection that swaps block A (`a1..a2`) and block B (`b1..b2`,
 * with `a2 < b1`), keeping any separating lines (`a2 + 1 .. b1 - 1`) in between.
 * When `A` and `B` are directly adjacent (`b1 === a2 + 1`), uses a single-delete + single-insert
 * move shape so `lineEndings.ts` carries mixed CRLF/LF endings with the moved block.
 */
function swapLineBlocks(
  state: EditorState,
  a1: number,
  a2: number,
  b1: number,
  b2: number,
  moving: 'a' | 'b',
): { changes: ChangeSet; selection: EditorSelection } {
  const doc = state.doc
  const aFrom = doc.line(a1).from
  const aTo = doc.line(a2).to
  const bFrom = doc.line(b1).from
  const bTo = doc.line(b2).to
  const range = state.selection.main

  const textA = doc.sliceString(aFrom, aTo)
  const textB = doc.sliceString(bFrom, bTo)
  const sep = b1 === a2 + 1 ? '\n' : doc.sliceString(aTo, bFrom)

  let changes: ChangeSet
  if (b1 === a2 + 1 && b2 < doc.lines) {
    const sliceA = doc.sliceString(aFrom, aTo + 1)
    changes = state.changes([
      { from: aFrom, to: aTo + 1, insert: '' },
      { from: bTo + 1, insert: sliceA },
    ])
  } else if (b1 === a2 + 1 && a1 > 1) {
    const sliceB = doc.sliceString(bFrom - 1, bTo)
    changes = state.changes([
      { from: aFrom - 1, insert: sliceB },
      { from: bFrom - 1, to: bTo, insert: '' },
    ])
  } else {
    changes = state.changes({ from: aFrom, to: bTo, insert: `${textB}${sep}${textA}` })
  }

  // Keep the selection at the exact same offset inside whichever block the user is moving.
  const shift = moving === 'a' ? textB.length + sep.length : -(textA.length + sep.length)
  const selection = EditorSelection.single(range.anchor + shift, range.head + shift)
  return { changes, selection }
}

/** Trims trailing blank lines from `[start..end]`, keeping at least `start`. */
function trimTrailingBlanks(state: EditorState, start: number, end: number): number {
  let last = end
  while (last > start && state.doc.line(last).text.trim() === '') last--
  return last
}

/** Finds the last line of the heading section starting at `startLine` with level `level`. */
function sectionEndLine(state: EditorState, startLine: number, level: number): number {
  for (let n = startLine + 1; n <= state.doc.lines; n++) {
    const h = headingLevel(state, n)
    if (h !== null && h <= level) return n - 1
  }
  return state.doc.lines
}

function moveListItem(
  state: EditorState,
  item: SyntaxNode,
  direction: 'up' | 'down',
): { changes: ChangeSet; selection: EditorSelection } | 'stay' {
  const sibling = siblingItem(item, direction)
  if (sibling === null) return 'stay'

  const first = direction === 'up' ? sibling : item
  const second = direction === 'up' ? item : sibling
  const a1 = state.doc.lineAt(first.from).number
  const a2 = state.doc.lineAt(Math.max(first.from, first.to - 1)).number
  const b1 = state.doc.lineAt(second.from).number
  const b2 = state.doc.lineAt(Math.max(second.from, second.to - 1)).number
  const moving = direction === 'up' ? 'b' : 'a'

  const swapped = swapLineBlocks(state, a1, a2, b1, b2, moving)
  const after = state.update({ changes: swapped.changes, selection: swapped.selection }).state
  const renumberSpecs = renumberListAt(after, a1)
  if (renumberSpecs.length === 0) return swapped

  const renumber = after.changes(renumberSpecs)
  const range = swapped.selection.main
  return {
    changes: swapped.changes.compose(renumber),
    selection: EditorSelection.single(
      renumber.mapPos(range.anchor, 1),
      renumber.mapPos(range.head, 1),
    ),
  }
}

function moveHeadingSection(
  state: EditorState,
  lineNumber: number,
  level: number,
  direction: 'up' | 'down',
): { changes: ChangeSet; selection: EditorSelection } | 'stay' {
  const ownRawEnd = sectionEndLine(state, lineNumber, level)
  let a1: number
  let aRawEnd: number
  let b1: number
  let bRawEnd: number
  let moving: 'a' | 'b'

  if (direction === 'up') {
    let prevHeading: number | null = null
    for (let n = lineNumber - 1; n >= 1; n--) {
      const h = headingLevel(state, n)
      if (h !== null && h <= level) {
        if (h === level) prevHeading = n
        break
      }
    }
    if (prevHeading === null) return 'stay'
    a1 = prevHeading
    aRawEnd = lineNumber - 1
    b1 = lineNumber
    bRawEnd = ownRawEnd
    moving = 'b'
  } else {
    const nextStart = ownRawEnd + 1
    if (nextStart > state.doc.lines) return 'stay'
    const nextLevel = headingLevel(state, nextStart)
    if (nextLevel !== level) return 'stay'
    a1 = lineNumber
    aRawEnd = ownRawEnd
    b1 = nextStart
    bRawEnd = sectionEndLine(state, nextStart, level)
    moving = 'a'
  }

  const aCoreEnd = trimTrailingBlanks(state, a1, aRawEnd)
  const bCoreEnd = trimTrailingBlanks(state, b1, bRawEnd)
  const trailA = aRawEnd - aCoreEnd
  const trailB = bRawEnd - bCoreEnd

  // When both sections carry the same number of trailing blank lines, swap the full adjacent ranges
  // so `lineEndings.ts` sees a pure move. Otherwise swap only the cores and keep the separator.
  if (trailA === trailB) {
    return swapLineBlocks(state, a1, aRawEnd, b1, bRawEnd, moving)
  }
  return swapLineBlocks(state, a1, aCoreEnd, b1, bCoreEnd, moving)
}

function moveStructure(direction: 'up' | 'down'): StateCommand {
  return ({ state, dispatch }) => {
    if (state.readOnly || state.selection.ranges.length !== 1) return false
    const range = state.selection.main
    const startLine = state.doc.lineAt(range.from).number
    const endLine = state.doc.lineAt(range.to).number
    if (startLine !== endLine) return false

    const item = itemOnLine(state, startLine)
    if (item !== null) {
      const res = moveListItem(state, item, direction)
      if (res !== 'stay') {
        dispatch(
          state.update({
            changes: res.changes,
            selection: res.selection,
            scrollIntoView: true,
            userEvent: 'move.line',
          }),
        )
      }
      return true
    }

    const level = headingLevel(state, startLine)
    if (level !== null) {
      const res = moveHeadingSection(state, startLine, level, direction)
      if (res !== 'stay') {
        dispatch(
          state.update({
            changes: res.changes,
            selection: res.selection,
            scrollIntoView: true,
            userEvent: 'move.line',
          }),
        )
      }
      return true
    }

    return false
  }
}

export const moveStructureUp: StateCommand = moveStructure('up')
export const moveStructureDown: StateCommand = moveStructure('down')

/** Smart Alt+Up / Alt+Down above CodeMirror's default moveLineUp / moveLineDown. */
export function structuralMove(): Extension {
  return Prec.high(
    keymap.of([
      { key: 'Alt-ArrowUp', run: moveStructureUp },
      { key: 'Alt-ArrowDown', run: moveStructureDown },
    ]),
  )
}
