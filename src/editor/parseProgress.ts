/**
 * How far the parser is in a text, and parsing on from there. Apart from `parsed.ts`, which asks the
 * preview: the Markdown language reports here, and the preview is drawn with that language.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'

/** The state `parseToward` is working on, or null between its calls. */
let parsing: EditorState | null = null
/**
 * How far the parser got for a state, whose tree grows only once a parse ends. By state and not by
 * text: tabs of one file share the text and each parses it for itself.
 */
const reached = new WeakMap<EditorState, number>()

/** The Markdown parser tells how far it is after each step (`markdownSupport.ts`). */
export function noteParsed(pos: number): void {
  if (parsing !== null && pos > (reached.get(parsing) ?? 0)) reached.set(parsing, pos)
}

/** The characters of `state` the parser has been through, in its tree or on the way to it. */
export function parsedChars(state: EditorState): number {
  return Math.max(syntaxTree(state).length, reached.get(state) ?? 0)
}

/**
 * Parses toward `upto` for about `budget` milliseconds, keeping the progress. True once the parser
 * got there, and then the next transaction made from `state` carries the longer tree.
 */
export function parseToward(state: EditorState, upto: number, budget: number): boolean {
  parsing = state
  try {
    return ensureSyntaxTree(state, Math.min(upto, state.doc.length), budget) !== null
  } finally {
    parsing = null
  }
}
