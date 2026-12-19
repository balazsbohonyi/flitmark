// @vitest-environment jsdom
/**
 * Where a document with frontmatter opens (P9.3-T90, ISC-1499 to ISC-1503): below the block, so that
 * it is collapsed, with the page at its top. The follower is the one a tab gets from its document.
 */
import { EditorView } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { Document } from '@/documents/document'
import { blocksOf } from '@/editor/livePreview/blocks'
import { previewEffect } from '@/editor/previewMode'
import { LF, uniformEndings } from '@/lib/endings'
import type { OpenedFile } from '@/platform'

const FRONT = '---\ntitle: Hello\ntags: [a, b]\n---'
const END = FRONT.length

function open(text: string, kind: OpenedFile['kind'] = 'markdown'): Document {
  const name = kind === 'markdown' ? 'a.md' : 'a.yaml'
  return new Document(
    {
      id: 1,
      path: `/t/${name}`,
      name,
      encoding: 'utf-8',
      bom: false,
      readOnly: null,
      size: text.length,
      hash: 'h',
      kind,
      text,
      endings: uniformEndings(LF),
    },
    () => undefined,
  )
}
const caretOf = (text: string, kind?: OpenedFile['kind']): number =>
  open(text, kind).followerFor('t').state.selection.main.head

/** The place the first show of a tab scrolls to. */
function shownAt(doc: Document, tab = 't'): number[] {
  const view = new EditorView({ parent: document.body })
  const seen: number[] = []
  const dispatch = view.dispatch.bind(view)
  view.dispatch = ((...specs: Parameters<EditorView['dispatch']>) => {
    for (const spec of specs) {
      const effects = 'effects' in spec ? [spec.effects].flat() : []
      for (const effect of effects) {
        const range = (effect?.value as { range?: { head: number } } | undefined)?.range
        if (range !== undefined) seen.push(range.head)
      }
    }
    dispatch(...specs)
  }) as EditorView['dispatch']
  const follower = doc.followerFor(tab)
  follower.show(view)
  follower.park()
  view.destroy()
  return seen
}

describe('the opening caret', () => {
  it('is on the first empty line after the block, past a heading or text (ISC-1499)', () => {
    expect(caretOf(`${FRONT}\n\n# Body\n`)).toBe(END + 1)
    expect(caretOf(`${FRONT}\n# Body\n\ntext\n`)).toBe(END + '\n# Body\n'.length)
    expect(caretOf(`${FRONT}\n# Body\ntext\n \t\nmore`)).toBe(END + '\n# Body\ntext\n'.length)
    expect(caretOf(`${FRONT}\n`)).toBe(END + 1)
    const { state } = open(`${FRONT}\n# Body\n\ntext\n`).followerFor('t')
    expect(blocksOf(state).map((block) => block.kind)).toEqual(['frontmatter'])
  })

  it('looks at 10 lines, and is right after the block when none is empty (ISC-1500)', () => {
    const lines = (n: number): string => 'x\n'.repeat(n)
    expect(caretOf(`${FRONT}\n${lines(9)}\nend`)).toBe(END + 1 + 18)
    expect(caretOf(`${FRONT}\n${lines(10)}\nend`)).toBe(END + 1)
    expect(caretOf(`${FRONT}\n${lines(12)}`)).toBe(END + 1)
  })

  it('does not go past a code block that starts first (ISC-1500)', () => {
    for (const fence of ['```', '~~~'])
      expect(caretOf(`${FRONT}\ntext\n${fence}js\na\n\nb\n${fence}\n`)).toBe(END + 1)
  })

  it('leaves a file that ends with its block open and untouched (ISC-1501)', () => {
    const doc = open(FRONT)
    const { state } = doc.followerFor('t')
    expect(state.selection.main.head).toBe(0)
    expect(blocksOf(state)).toEqual([])
    for (const text of [FRONT, `${FRONT}\n\nbody`]) {
      const other = open(text)
      other.followerFor('t')
      expect(other.master.doc.toString()).toBe(text)
      expect(other.dirty).toBe(false)
      expect(other.canUndo()).toBe(false)
    }
  })

  it('stays at the start without frontmatter and in files that are not Markdown (ISC-1502)', () => {
    expect(caretOf('# Title\n\ntext\n')).toBe(0)
    expect(caretOf('---\ntitle: a\n\ntext\n')).toBe(0)
    expect(caretOf('---\na: 1\n---\n\nb: 2\n', 'text')).toBe(0)
  })

  it('is the same in source view, with the page at its top (ISC-1503)', () => {
    const long = `---\n${'a: 1\n'.repeat(150)}---\n\nbody\n`
    const doc = open(long)
    const follower = doc.followerFor('t')
    const landing = long.indexOf('\n\nbody') + 1
    follower.dispatch({ effects: previewEffect(follower.state, false) ?? [] })
    expect(follower.state.selection.main.head).toBe(landing)
    expect(shownAt(doc)).toEqual([0])
    follower.dispatch({ effects: previewEffect(follower.state, true) ?? [] })
    expect(blocksOf(follower.state).map((block) => block.kind)).toEqual(['frontmatter'])
  })

  it('opens a tab at its caret once someone has placed it', () => {
    const text = `${FRONT}\n\nbody\n`
    const placed = open(text)
    placed.followerFor('t').dispatch({ selection: { anchor: text.length } })
    expect(shownAt(placed)).toEqual([text.length])
    const saved = open(text)
    saved.seedCaret('t', { anchor: 5, head: 5 })
    expect(shownAt(saved)).toEqual([5])
  })
})
