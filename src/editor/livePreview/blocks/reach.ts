/**
 * How far an edit reaches: the stretch of text whose blocks can read differently after it. The block
 * layer, the folds and the index of definitions each keep what they have read of the document, and
 * read again only what is in reach.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorState, Transaction } from '@codemirror/state'

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

export interface Span {
  from: number
  to: number
}

/**
 * `[from, to]` widened to whole lines, `pad` more lines on each side. A table's shape depends on
 * the lines beside it, so an edit next to one has to look at it too. A scan returns a table whole
 * whenever it touches the span, so the span itself need not reach the table's far end.
 */
export function widen(state: EditorState, from: number, to: number, pad: number): Span {
  const doc = state.doc
  const first = Math.max(1, doc.lineAt(from).number - pad)
  const last = Math.min(doc.lines, doc.lineAt(to).number + pad)
  return { from: doc.line(first).from, to: doc.line(last).to }
}

/** The kinds of block that can run on into a block that starts on the next line. */
const ENCLOSED = new Set(['Paragraph', 'Table', 'HTMLBlock', 'SetextHeading1', 'SetextHeading2'])

/** The top-level block that holds `pos`, or null when it is not one of the kinds in ENCLOSED. */
function blockAt(state: EditorState, pos: number, side: -1 | 1): Span | null {
  let node: SyntaxNode | null = syntaxTree(state).resolve(pos, side)
  while (node?.parent != null && !node.parent.type.isTop) node = node.parent
  if (node?.parent == null || !ENCLOSED.has(node.name)) return null
  return { from: node.from, to: node.to }
}

/**
 * `span` grown to the whole of each top-level block it touches, and to the paragraphs, tables and
 * HTML blocks that follow or precede those on the very next line. Taking out a blank line joins two
 * paragraphs, a list or a quote takes in the lines after it, and a table or an `<img>` line that is
 * not at the start of its paragraph reads differently, so a change can reach blocks further than
 * the next line.
 */
export function enclose(state: EditorState, span: Span): Span {
  const doc = state.doc
  let { from, to } = span
  syntaxTree(state).iterate({
    from: span.from,
    to: span.to,
    enter(node) {
      if (node.type.isTop) return true
      from = Math.min(from, node.from)
      to = Math.max(to, node.to)
      return false
    },
  })
  // A block that starts on the line after another ends (no blank line between) belongs with it: a
  // table can follow a paragraph directly, and a change in one can make or unmake the other.
  for (let grew = true; grew;) {
    grew = false
    const after = doc.lineAt(to)
    if (after.number < doc.lines) {
      const next = doc.line(after.number + 1)
      // A block starts at its first character, not at the margin before it.
      const indent = next.text.length - next.text.trimStart().length
      const block = next.text.trim() === '' ? null : blockAt(state, next.from + indent, 1)
      if (block !== null && block.to > to) {
        to = block.to
        grew = true
      }
    }
    const before = doc.lineAt(from)
    if (before.number > 1) {
      const prev = doc.line(before.number - 1)
      const block = prev.text.trim() === '' ? null : blockAt(state, prev.to, -1)
      if (block !== null && block.from < from) {
        from = block.from
        grew = true
      }
    }
  }
  return { from, to }
}

/**
 * How far an edit that reads `to` characters again changes what the text is: up to the first block
 * both trees have at the same place. A code fence that an edit opens or closes turns the text far
 * below it into code or back.
 */
export function agreeFrom(tr: Transaction, to: number, known: number): number {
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
