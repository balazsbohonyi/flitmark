import type { BlockContext, InlineContext, Line, MarkdownConfig } from '@lezer/markdown'

/**
 * Footnotes as a part of the Markdown tree (issue #48), read as GitHub's renderer reads them (asked on
 * 2026-12-25; the texts are in tests/editor/footnoteParse.test.ts). Without this the parser takes
 * `[^1]` for a link, and `[^1]: word` for the definition of one.
 *
 * - `FootnoteReference`: `[^label]` in text, whether or not anything defines the label. The parser
 *   cannot know that; `footnotes.ts` does.
 * - `FootnoteDefinition`: a block that starts with a `FootnoteLabel`, `[^label]:`. Like a list item it
 *   holds blocks, and the lines indented by four go on with it. It ends a paragraph above it.
 */

const OPEN = 91
const CLOSE = 93
const CARET = 94
const BANG = 33
const PAREN = 40
/** How far a definition's later lines are indented. */
const INDENT = 4

const LABEL = /^\[\^[^[\]\s]+\]/
const DEFINITION = /^(\[\^[^[\]\s]+\]:)[ \t]*/
/** `(address "title")`: with it right behind, `[^a]` is the text of a link. */
const TARGET =
  /^\(\s*(?:<[^<>\n]*>|(?:[^\s()\\]|\\.|\([^\s()]*\))*)(?:\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?\s*\)/

/** Where the reference that starts at `pos` ends, or -1 when there is none. */
function referenceEnd(cx: InlineContext, pos: number): number {
  if (cx.char(pos) !== OPEN || cx.char(pos + 1) !== CARET) return -1
  const label = LABEL.exec(cx.slice(pos, cx.end))
  if (label === null) return -1
  const end = pos + label[0].length
  if (cx.char(end) === PAREN && TARGET.test(cx.slice(end, cx.end))) return -1
  return end
}

function parseReference(cx: InlineContext, next: number, pos: number): number {
  // `![^a]` is an exclamation mark and a reference.
  const at = next === BANG ? pos + 1 : pos
  if (next === OPEN || next === BANG) {
    const end = referenceEnd(cx, at)
    return end < 0
      ? -1
      : cx.addElement(
          cx.elt('FootnoteReference', at, end, [
            cx.elt('FootnoteMark', at, at + 1),
            cx.elt('FootnoteMark', end - 1, end),
          ]),
        )
  }
  // `[text][^a]` is text in brackets and a reference, not a link by the label `^a`.
  if (next === CLOSE && referenceEnd(cx, pos + 1) >= 0) return pos + 1
  return -1
}

function definitionAt(line: Line): RegExpExecArray | null {
  if (line.next !== OPEN || line.indent >= line.baseIndent + 4) return null
  return DEFINITION.exec(line.text.slice(line.pos))
}

function parseDefinition(cx: BlockContext, line: Line): boolean | null {
  const found = definitionAt(line)
  if (found === null) return false
  const [all, label = ''] = found
  const from = cx.lineStart + line.pos
  cx.startComposite('FootnoteDefinition', line.pos, INDENT)
  const end = from + label.length
  cx.addElement(
    cx.elt('FootnoteLabel', from, end, [
      cx.elt('FootnoteMark', from, from + 1),
      cx.elt('FootnoteMark', end - 2, end),
    ]),
  )
  line.moveBase(line.pos + all.length)
  // Null says a block was opened, and that the rest of the line is its content.
  return null
}

/** The Markdown parser extension: pass it to `markdown({ extensions })`. */
export const footnoteMarkdown: MarkdownConfig = {
  defineNodes: [
    { name: 'FootnoteReference' },
    { name: 'FootnoteLabel' },
    { name: 'FootnoteMark' },
    {
      name: 'FootnoteDefinition',
      block: true,
      composite(_cx, line, value) {
        if (line.next >= 0 && line.indent < line.baseIndent + value) return false
        line.moveBaseColumn(line.baseIndent + value)
        return true
      },
    },
  ],
  parseInline: [{ name: 'FootnoteReference', parse: parseReference, before: 'Link' }],
  parseBlock: [
    {
      name: 'FootnoteDefinition',
      before: 'FencedCode',
      parse: parseDefinition,
      endLeaf: (_cx, line) => definitionAt(line) !== null,
    },
  ],
}
