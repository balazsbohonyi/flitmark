/**
 * Code cut into colored stretches, for places that show a code sample outside an editor (the font
 * preset preview in Settings). It colors with the same tags the editor does (`tokenClasses` in
 * `highlight.ts`), so each stretch names a theme token and a theme switch recolors it as it
 * recolors the editor.
 */
import { highlightTree } from '@lezer/highlight'
import { languageForFile } from './codeLanguages'
import { tokenClasses } from './highlight'

export interface CodeSpan {
  readonly text: string
  /** The theme token that colors the stretch (`syntax-keyword`), or null for plain text. */
  readonly token: string | null
}

/**
 * `code` as stretches that join back into exactly `code`, colored by the language the file name
 * `file` says (`sample.ts`). The language loads the first time and not before; one that cannot be
 * found or loaded gives the whole text as one plain stretch.
 */
export async function codeSpans(code: string, file: string): Promise<readonly CodeSpan[]> {
  const plain: readonly CodeSpan[] = [{ text: code, token: null }]
  let support
  try {
    support = await languageForFile(file)
  } catch {
    return plain
  }
  if (support === null) return plain
  const tree = support.language.parser.parse(code)
  const spans: CodeSpan[] = []
  let at = 0
  highlightTree(tree, tokenClasses, (from, to, classes) => {
    if (from > at) spans.push({ text: code.slice(at, from), token: null })
    spans.push({ text: code.slice(from, to), token: classes.slice(classes.lastIndexOf(' ') + 1) })
    at = to
  })
  if (at < code.length) spans.push({ text: code.slice(at), token: null })
  return spans
}
