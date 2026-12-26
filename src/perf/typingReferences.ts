import { StateEffect, type Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { blocksOf, imagesMoved } from '@/editor/livePreview/blocks/field'
import { imageContext } from '@/editor/livePreview/blocks/image'
import { ImageWidget } from '@/editor/livePreview/blocks/widgets'
import type { ScenarioContext, ScenarioOutput } from './params'
import { sleep, waitUntil } from './support'
import { typing, type TypingMode } from './typing'

/** 1 MB of paragraphs full of reference links and images, each with a definition. */
const REFERENCES_NOTE = 'references-1mb.md'

/** In the middle: after the first sentence of a paragraph, or in the address of a picture's definition. */
function pickCaret(doc: Text, inDefinition: boolean): number {
  for (let n = Math.floor(doc.lines / 2); n <= doc.lines; n++) {
    const line = doc.line(n)
    const isDefinition = /^\[image \d+\]: /.test(line.text)
    if (isDefinition !== inDefinition || (!inDefinition && !line.text.includes('!['))) continue
    const at = line.text.indexOf(inDefinition ? '.png' : '. ')
    if (at >= 0) return line.from + at + (inDefinition ? 0 : 2)
  }
  throw new Error('the references note has no place to type in its second half')
}

/** What the pictures on the page load, one address a line. */
const shown = (view: EditorView): string =>
  blocksOf(view.state)
    .filter(({ from, to }) => from <= view.viewport.to && to >= view.viewport.from)
    .flatMap(({ widget }) => (widget instanceof ImageWidget ? [widget.src ?? ''] : []))
    .join('\n')

/** Gives every picture an address of its own that fails at once and asks no server for anything. */
const pictures = imageContext.of({
  folder: () => 'C:/notes',
  boundary: () => null,
  url: (path) => `data:image/png,${encodeURIComponent(path)}`,
})

/**
 * ISC-1663: typing in a document full of references. In the definition of a picture that is on the
 * page every key gives its label another address, which is the most an edit can ask of the index.
 */
export async function typingReferences(
  ctx: ScenarioContext,
  mode: TypingMode,
  inDefinition: boolean,
): Promise<ScenarioOutput> {
  let view: EditorView | undefined
  let before = ''
  const out = await typing(
    ctx,
    mode,
    REFERENCES_NOTE,
    async (editor) => {
      view = editor
      editor.dispatch({ effects: StateEffect.appendConfig.of(pictures) })
      editor.dispatch({ effects: imagesMoved.of(null) })
      // The parser gets to the middle of the file some time after the jump there.
      await waitUntil(() => shown(editor) !== '', 20_000, 'a picture drawn by reference')
      await sleep(500)
      before = shown(editor)
    },
    { stickyHeadings: true, minimap: true, caret: (doc) => pickCaret(doc, inDefinition) },
  )
  if (inDefinition)
    // Drawn again once the typing pauses, so no key pays for it.
    await waitUntil(
      () => view !== undefined && shown(view) !== before,
      5_000,
      'a picture drawn from its new definition',
    )
  return { ...out, values: { ...out.values, picturesDrawn: before.split('\n').length } }
}
