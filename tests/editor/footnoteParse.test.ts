/** What the parser takes for a footnote (issue #48, ISC-1665). */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { markdownSupport } from '@/editor/markdownSupport'

const stateOf = (doc: string): EditorState =>
  EditorState.create({ doc, extensions: [markdownSupport()] })

/** The tree of the whole text, one `name from-to` a node. */
function nodesOf(state: EditorState): string[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 60_000)
  if (tree === null) throw new Error('not parsed')
  const nodes: string[] = []
  tree.iterate({
    enter(node) {
      nodes.push(`${node.name} ${String(node.from)}-${String(node.to)}`)
    },
  })
  return nodes
}

/** The references and labels of definitions in `doc`, as text. */
function footnotes(doc: string): string[] {
  const state = stateOf(doc)
  const found: string[] = []
  ensureSyntaxTree(state, doc.length, 60_000)?.iterate({
    enter({ name, from, to }) {
      if (name === 'FootnoteReference' || name === 'FootnoteLabel') found.push(doc.slice(from, to))
    },
  })
  return found
}

describe('footnotes are read as on GitHub (ISC-1665)', () => {
  // Each text went through GitHub's renderer on 2026-12-25.
  it.each<[string, string, string[]]>([
    ['side by side', 'x[^a][^b]', ['[^a]', '[^b]']],
    ['before an address, which makes a link', 'x[^a](https://e.com)', []],
    ['before parentheses that are no address', 'y[^a](not a link', ['[^a]']],
    ['before words in parentheses', 'y[^a](see below)', ['[^a]']],
    ['after text in brackets', '[text][^a]', ['[^a]']],
    ['a blank in the label', 'x[^a b]', []],
    ['after an exclamation mark', 'x![^a]', ['[^a]']],
    ['in bold, a link and a heading', '# **x[^a]** [l[^b]](https://e.com)', ['[^a]', '[^b]']],
    ['escaped and in code', 'x\\[^a] `[^a]`', []],
    ['odd letters', 'x[^a*b*] y[^ä.1-_]', ['[^a*b*]', '[^ä.1-_]']],
    ['in the middle of a line, with a colon', 'x [^a]: y', ['[^a]']],
    ['in a table', '| a[^a] |\n|---|\n| b[^b] |', ['[^a]', '[^b]']],
    ['a definition', '[^a]: Aa', ['[^a]:']],
    ['a definition of one word is no link definition', '[^a]: https://e.com', ['[^a]:']],
    ['with no space after it', '[^a]:NoSpace', ['[^a]:']],
    ['an empty one', '[^a]:\n\nAfter', ['[^a]:']],
    ['three spaces in', '   [^a]: Three', ['[^a]:']],
    ['four spaces in, which is code', 'x\n\n    [^a]: Four', []],
    ['ending a paragraph', 'text\n[^a]: Interrupts', ['[^a]:']],
    ['one after another', '[^a]: Aa\n[^b]: Bb', ['[^a]:', '[^b]:']],
    ['in a list and in a quote', '- [^a]: List\n\n> [^b]: Quote', ['[^a]:', '[^b]:']],
    ['in a fence and in HTML', '```\n[^a]: x\n```\n\n<div>\nx[^a]\n</div>', []],
    ['a use in a definition', '[^a]: Aa with[^b]', ['[^a]:', '[^b]']],
  ])('%s', (_name, doc, expected) => {
    expect(footnotes(doc)).toEqual(expected)
  })

  it('gives a definition the blocks indented by four, and the lines right after it', () => {
    const doc = '[^a]: One\nlazy\n\n    Two *it*\n\n    - list\n\nAfter'
    const names = nodesOf(stateOf(doc))
    expect(names).toContain(`FootnoteDefinition 0-${String(doc.indexOf('\n\nAfter'))}`)
    expect(names.filter((name) => name.startsWith('Paragraph'))).toHaveLength(4)
    expect(names.some((name) => name.startsWith('BulletList'))).toBe(true)
    expect(names.some((name) => name.startsWith('CodeBlock'))).toBe(false)
  })

  it('leaves a label with a blank to the link definitions', () => {
    expect(nodesOf(stateOf('[^a b]: Aa')).some((name) => name.startsWith('LinkReference'))).toBe(
      true,
    )
  })

  it('parses the same after an edit as from the start', () => {
    let seed = 48
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    const pieces = ['[^a]', '[^a]: x', '\n', '\n\n', '    ', '- ', '> ', '```\n', ' w ', '[^b]:']
    let state = stateOf('x[^a]\n\n[^a]: One\n\n    Two\n\n- i\n\n  [^b]: B\n\nend')
    nodesOf(state)
    for (let step = 0; step < 300; step++) {
      const from = random(state.doc.length + 1)
      const to = Math.min(state.doc.length, from + (random(3) === 0 ? random(8) : 0))
      const insert = random(4) === 0 ? '' : (pieces[random(pieces.length)] ?? '')
      state = state.update({ changes: { from, to, insert } }).state
      expect(nodesOf(state), `step ${String(step)}`).toEqual(nodesOf(stateOf(state.doc.toString())))
    }
    expect(syntaxTree(state).length).toBeGreaterThan(0)
  })
})
