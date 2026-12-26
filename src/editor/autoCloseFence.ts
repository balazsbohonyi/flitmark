import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  type EditorState,
  type StateCommand,
  type TransactionSpec,
} from '@codemirror/state'
import { settings } from '@/lib/settings'

/**
 * Auto-closes unclosed fenced code blocks (```` ``` ```` / `~~~`) and display math blocks (`$$`,
 * when `editor.math` is on) on Enter (ISC-1699 to ISC-1703). Preserves quote bars and indentation,
 * skips already-closed blocks and code blocks, and undoes in one step.
 */

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

const QUOTE_AND_INDENT = /^((?:[ \t]*>[ \t]?)*)([ \t]*)/
const LIST_MARKER = /^((?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?[ \t]+)/
const BACKTICK_OPEN = /^(`{3,})[^`]*$/
const TILDE_OPEN = /^(~{3,}).*$/

function isClosingFence(lineText: string, fence: string): boolean {
  const tail = lineText.replace(/^(?:[ \t]*>[ \t]?)*[ \t]*/, '').trimEnd()
  if (tail.length < fence.length) return false
  const ch = fence.charCodeAt(0)
  for (let i = 0; i < tail.length; i++) {
    if (tail.charCodeAt(i) !== ch) return false
  }
  return true
}

/**
 * The transaction that inserts a blank line and matching closing fence when the caret sits at the
 * end of an unclosed opening fence or `$$` line, or null when plain Enter should run.
 */
export function autoCloseFenceSpec(
  state: EditorState,
  math = settings.editor.math,
): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const range = state.selection.main
  if (!range.empty) return null
  const line = state.doc.lineAt(range.head)
  if (range.head !== line.to) return null

  const lead = QUOTE_AND_INDENT.exec(line.text)
  const bars = lead?.[1] ?? ''
  const indent = lead?.[2] ?? ''
  let rest = line.text.slice(bars.length + indent.length)
  let markerSpace = ''
  const list = LIST_MARKER.exec(rest)
  if (list?.[1] !== undefined) {
    markerSpace = ' '.repeat(list[1].length)
    rest = rest.slice(list[1].length)
  }

  let kind: 'fence' | 'math'
  let fence: string
  const backtick = BACKTICK_OPEN.exec(rest)
  const tilde = backtick === null ? TILDE_OPEN.exec(rest) : null
  if (backtick?.[1] !== undefined) {
    kind = 'fence'
    fence = backtick[1]
  } else if (tilde?.[1] !== undefined) {
    kind = 'fence'
    fence = tilde[1]
  } else if (rest.trimEnd() === '$$') {
    if (!math) return null
    kind = 'math'
    fence = '$$'
  } else {
    return null
  }

  const fenceStart = line.from + line.text.length - rest.length
  const tree = ensureSyntaxTree(state, line.to, 50) ?? syntaxTree(state)
  // Walk all the way to the root so nested Markdown parse trees inside ```` ```md ```` blocks still
  // see their enclosing outer `FencedCode`.
  for (let node: SyntaxNode | null = tree.resolveInner(fenceStart, 1); node; node = node.parent) {
    if (node.name === 'CodeBlock') return null
    if (kind === 'math' && (node.name === 'FencedCode' || node.name === 'MathBlock')) {
      return null
    }
    if (kind === 'fence' && (node.name === 'FencedCode' || node.name === 'MathBlock')) {
      const startLine = state.doc.lineAt(node.from).number
      if (startLine < line.number) return null
      const lastLine = state.doc.lineAt(Math.max(node.from, node.to - 1))
      if (lastLine.number > line.number && isClosingFence(lastLine.text, fence)) {
        return null
      }
    }
  }

  const prefix = `${bars}${indent}${markerSpace}`
  const middle = `\n${prefix}`
  const insert = `${middle}\n${prefix}${fence}`
  return {
    changes: { from: line.to, insert },
    selection: EditorSelection.cursor(line.to + middle.length),
    scrollIntoView: true,
    userEvent: 'input',
  }
}

/** Enter command: auto-closes an unclosed code fence or display math block when applicable. */
export const autoCloseFence: StateCommand = ({ state, dispatch }) => {
  const spec = autoCloseFenceSpec(state)
  if (spec === null) return false
  dispatch(state.update(spec))
  return true
}
