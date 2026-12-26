import type { Text } from '@codemirror/state'
import type { ScenarioContext, ScenarioOutput } from './params'
import { sleep, waitUntil } from './support'
import { typing, type TypingMode } from './typing'

/** 1 MB of paragraphs and tables full of footnotes, each with a definition. */
const FOOTNOTES_NOTE = 'footnotes-1mb.md'

/** In the middle: after the first number of a paragraph, or in the text of a definition. */
function pickCaret(doc: Text, inDefinition: boolean): number {
  for (let n = Math.floor(doc.lines / 2); n <= doc.lines; n++) {
    const line = doc.line(n)
    if (line.text.startsWith('[^') !== inDefinition || !line.text.includes('[^')) continue
    if (line.text.startsWith('|')) continue
    const at = line.text.indexOf(inDefinition ? ': ' : '] ')
    if (at >= 0) return line.from + at + 2
  }
  throw new Error('the footnotes note has no place to type in its second half')
}

/** ISC-1672: typing in a document full of footnotes, with numbers on the page in text and tables. */
export async function typingFootnotes(
  ctx: ScenarioContext,
  mode: TypingMode,
  inDefinition: boolean,
): Promise<ScenarioOutput> {
  let numbersDrawn = 0
  const out = await typing(
    ctx,
    mode,
    FOOTNOTES_NOTE,
    async (view) => {
      const count = (): number => view.dom.querySelectorAll('.cm-content .cm-md-footnote').length
      // The parser gets to the middle of the file some time after the jump there.
      await waitUntil(() => count() > 0, 20_000, 'a footnote drawn')
      await sleep(500)
      numbersDrawn = count()
    },
    { stickyHeadings: true, minimap: true, caret: (doc) => pickCaret(doc, inDefinition) },
  )
  return { ...out, values: { ...out.values, numbersDrawn } }
}
