import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { settings } from '@/lib/settings'

/**
 * Wraps a non-empty selection in a Markdown delimiter when typed directly (ISC-1689, ISC-1690).
 * Keeps the inner text selected so typing `*` twice produces `**text**` and typing `~` twice
 * produces `~~text~~`. Skips code blocks, inline code, disabled math (`$`), plain-source tabs
 * (which never install this extension) and read-only views.
 */

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

const DELIMITERS: Readonly<Record<string, readonly [open: string, close: string]>> = {
  '*': ['*', '*'],
  _: ['_', '_'],
  '`': ['`', '`'],
  '~': ['~', '~'],
  $: ['$', '$'],
  '[': ['[', ']'],
}

function posInCode(tree: ReturnType<typeof syntaxTree>, pos: number, bias: -1 | 1): boolean {
  // Walk all the way to the root so nested Markdown trees inside ```` ```md ```` blocks still see
  // their enclosing `FencedCode`.
  for (let node: SyntaxNode | null = tree.resolveInner(pos, bias); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
    if (node.name === 'InlineCode' && node.from < pos && pos < node.to) return true
  }
  return false
}

/**
 * The transaction that wraps `state`'s selection with `text` when `text` is a supported Markdown
 * delimiter, or null when the key should insert normally.
 */
export function wrapSelectionSpec(
  state: EditorState,
  text: string,
  math = settings.editor.math,
): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const range = state.selection.main
  if (range.empty) return null
  if (text === '$' && !math) return null
  const pair = DELIMITERS[text]
  if (pair === undefined) return null
  const tree = ensureSyntaxTree(state, range.to, 50) ?? syntaxTree(state)
  if (posInCode(tree, range.from, 1) || posInCode(tree, range.to, -1)) return null
  const [open, close] = pair
  return {
    changes: [
      { from: range.from, insert: open },
      { from: range.to, insert: close },
    ],
    selection: EditorSelection.range(range.anchor + open.length, range.head + open.length),
    scrollIntoView: true,
    userEvent: 'input.format',
  }
}

/** Intercepts single-character typing over a selection in Markdown views. */
export function wrapSelection(): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (view.composing || from === to || text.length !== 1) return false
    const main = view.state.selection.main
    if (view.state.selection.ranges.length !== 1 || main.from !== from || main.to !== to) {
      return false
    }
    const spec = wrapSelectionSpec(view.state, text)
    if (spec === null) return false
    view.dispatch(spec)
    return true
  })
}
