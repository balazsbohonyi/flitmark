/**
 * Where YAML frontmatter is, found from the text and not from the syntax tree.
 *
 * The Markdown parser reads `---` as a rule and the lines under it as a paragraph or a heading,
 * and a parser extension that claimed the block would have to look ahead for the closing line.
 * CodeMirror reuses the parse of an unchanged first line when something is typed further down, so
 * typing the closing `---` would not turn the block on until the document was parsed again from
 * scratch. Reading the text has no such memory: it gives the same answer for the same text.
 *
 * Both live-preview layers ask here and leave this range alone, so nothing in it is styled or
 * drawn as a heading, a table or an image.
 */
import type { Text } from '@codemirror/state'

/** The most lines a frontmatter block may span, closing line included. A longer one is not frontmatter. */
export const FRONTMATTER_MAX_LINES = 200

const OPENING = /^---[ \t]*$/
const CLOSING = /^(?:---|\.\.\.)[ \t]*$/

/**
 * The end of the frontmatter at the very start of `doc` (the end of its closing line), or null
 * when the document does not start with a complete block. The block starts at position 0.
 */
export function frontmatterEnd(doc: Text): number | null {
  if (doc.lines < 2 || !OPENING.test(doc.line(1).text)) return null
  const last = Math.min(doc.lines, FRONTMATTER_MAX_LINES)
  for (let n = 2; n <= last; n++) {
    const line = doc.line(n)
    if (CLOSING.test(line.text)) return line.to
  }
  return null
}

/** How many lines after the frontmatter are looked at for an empty one to open the document on. */
export const LANDING_LINES = 10

const CODE_FENCE = /^ {0,3}(?:```|~~~)/

/**
 * Where the caret of a document opens, so that its frontmatter is collapsed: the first empty line
 * soon after the block, as a caret there shows no syntax of a heading on the way. With none near,
 * or a code block first (its empty lines are inside it), the line right after the block. Null with
 * no frontmatter, or with no line after it.
 */
export function landingAfterFrontmatter(doc: Text): number | null {
  const end = frontmatterEnd(doc)
  if (end === null || end === doc.length) return null
  const first = doc.lineAt(end).number + 1
  const last = Math.min(doc.lines, first + LANDING_LINES - 1)
  for (let n = first; n <= last; n++) {
    const line = doc.line(n)
    if (line.text.trim() === '') return line.from
    if (CODE_FENCE.test(line.text)) break
  }
  return doc.line(first).from
}

/** A key at the margin, quoted or plain, then a colon that ends the line or has a blank after it. */
const TOP_LEVEL_KEY = /^(?:"[^"]*"|'[^']*'|(?![-?][ \t])[^\s#"'[\]{}&*!|>%@`].*?)[ \t]*:(?:[ \t]|$)/

/** How many top-level keys a frontmatter block has, from its text with both fences. */
export function frontmatterFields(source: string): number {
  return source
    .split('\n')
    .slice(1, -1)
    .filter((line) => TOP_LEVEL_KEY.test(line)).length
}
