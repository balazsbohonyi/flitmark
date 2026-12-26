/**
 * The index of link definitions (issue #47: ISC-1660, ISC-1663): what counts as one, and that an
 * index kept through edits says what one read anew would, while it reads only a few lines.
 */
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import {
  changedDefinitions,
  definitionField,
  definitionOf,
  definitionReads,
} from '@/editor/definitions'
import { markdownSupport } from '@/editor/markdownSupport'

function stateOf(doc: string): EditorState {
  const state = EditorState.create({ doc, extensions: [markdownSupport(), definitionField] })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state.update({}).state
}
/** A transaction, then one more with the parse done, as the parser catching up would. */
function edit(state: EditorState, from: number, to: number, insert: string): EditorState {
  const next = state.update({ changes: { from, to, insert } }).state
  ensureSyntaxTree(next, next.doc.length, 5000)
  return next.update({}).state
}
const target = (doc: string, label: string): string | null =>
  definitionOf(stateOf(doc), label)?.target ?? null

describe('what a definition is', () => {
  it.each([
    ['a plain one', '[a]: x.png', 'x.png'],
    ['with a title', '[a]: x.png "T"', 'x.png'],
    ['in angle brackets', '[a]: <x y.png>', '<x y.png>'],
    ['with no blank after the colon', '[a]:x.png', 'x.png'],
    ['in a list item', '- item\n\n  [a]: x.png', 'x.png'],
    ['after a list marker', '- [a]: x.png', 'x.png'],
    ['in a quote', '> [a]: x.png', 'x.png'],
    ['the first of two', '[a]: x.png\n[a]: y.png', 'x.png'],
    ['whatever its case and blanks', '[  A ]: x.png', 'x.png'],
    ['in a fence', '```\n[a]: x.png\n```', null],
    ['in indented code', 'text\n\n    [a]: x.png', null],
    ['in an HTML block', '<div>\n[a]: x.png\n</div>', null],
    ['in the middle of a paragraph', 'text\n[a]: x.png', null],
    ['with text after it', '[a]: x.png and more', null],
    ['with no address', '[a]:', null],
  ])('%s', (_name, line, wanted) => {
    expect(target(`top\n\n${line}\n\nend`, 'a')).toBe(wanted)
  })

  it('reads the title in each of its three quotes', () => {
    for (const title of ['"T"', "'T'", '(T)'])
      expect(definitionOf(stateOf(`[a]: x ${title}`), 'a')).toMatchObject({ title: 'T' })
    expect(definitionOf(stateOf('[a]: x'), 'a')).toMatchObject({ title: null })
  })

  it('counts a line past what the parser has read by its form', () => {
    const doc = `${'A paragraph of text.\n\n'.repeat(20000)}[a]: x.png\n`
    const state = EditorState.create({ doc, extensions: [markdownSupport(), definitionField] })
    expect(definitionOf(state, 'a')?.target).toBe('x.png')
  })
})

describe('an index kept through edits (ISC-1660)', () => {
  it('says which labels changed, once', () => {
    let state = stateOf('![a]\n\n[a]: x.png\n\nend')
    expect(definitionOf(state, 'a')?.target).toBe('x.png')
    const at = state.doc.toString().indexOf('x.png')
    const next = state.update({ changes: { from: at, to: at + 1, insert: 'y' } }).state
    expect([...changedDefinitions(next)]).toEqual(['a'])
    expect([...changedDefinitions(next.update({ selection: { anchor: 1 } }).state)]).toEqual([])
    // Typing elsewhere changes no label, and neither does a second definition of one.
    state = edit(state, 0, 0, 'word ')
    expect([...changedDefinitions(state)]).toEqual([])
    const second = state.update({ changes: { from: state.doc.length, insert: '\n\n[a]: z' } }).state
    expect([...changedDefinitions(second)]).toEqual([])
  })

  it('follows a fence opened far above the definition, and closed again', () => {
    const filler = 'A paragraph of text.\n\n'.repeat(50)
    let state = stateOf(`top\n\n${filler}[a]: x.png\n`)
    expect(definitionOf(state, 'a')).not.toBeNull()
    state = edit(state, 5, 5, '```\n')
    expect(definitionOf(state, 'a')).toBeNull()
    state = edit(state, 9, 9, '```\n')
    expect(definitionOf(state, 'a')?.target).toBe('x.png')
  })

  it('equals one read anew after each of 400 random edits', () => {
    let seed = 47
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    const parts = [
      '[a]: one.png\n',
      '[b]: two.png "T"\n',
      '[A]: three.png\n',
      '> [c]: four.png\n',
      '- [b]: five.png\n',
      '\n',
      '\n\n',
      '```\n',
      'text',
      '![a] ',
      '[',
      ']: ',
      '<div>\n',
      '    ',
      'x',
    ]
    const pick = (): string => parts[Math.floor(next() * parts.length)] ?? ''
    for (let round = 0; round < 20; round++) {
      let state = stateOf(Array.from({ length: 30 }, pick).join(''))
      definitionOf(state, 'a')
      for (let step = 0; step < 20; step++) {
        const from = Math.floor(next() * (state.doc.length + 1))
        const to = Math.min(state.doc.length, from + (next() < 0.4 ? Math.floor(next() * 12) : 0))
        const before = ['a', 'b', 'c'].map((label) => definitionOf(state, label))
        const direct = state.update({ changes: { from, to, insert: next() < 0.8 ? pick() : '' } })
        const now = direct.state
        ensureSyntaxTree(now, now.doc.length, 5000)
        const done = now.update({}).state
        const fresh = stateOf(done.doc.toString())
        const told = new Set([...changedDefinitions(now), ...changedDefinitions(done)])
        for (const [at, label] of ['a', 'b', 'c'].entries()) {
          const [old, kept, anew] = [
            before[at],
            definitionOf(done, label),
            definitionOf(fresh, label),
          ]
          const where = `round ${String(round)} step ${String(step)} ${label}: ${JSON.stringify(done.doc.toString())}`
          expect([kept?.target, kept?.title], where).toEqual([anew?.target, anew?.title])
          if (old?.target !== kept?.target || old?.title !== kept?.title)
            expect(told.has(label), where).toBe(true)
        }
        state = done
      }
    }
  })
})

describe('what it reads (ISC-1663)', () => {
  const long = `![a]\n\n${'A paragraph of text.\n\n'.repeat(3000)}[a]: x.png\n`

  it('nothing until something asks, then the text once', () => {
    definitionReads.lines = 0
    let state = stateOf(long)
    state = edit(state, 6, 6, 'x')
    expect(definitionReads.lines).toBe(0)
    definitionOf(state, 'a')
    definitionOf(state, 'b')
    expect(definitionReads.lines).toBe(state.doc.lines)
  })

  it('the lines of an edit after that', () => {
    let state = stateOf(long)
    definitionOf(state, 'a')
    definitionReads.lines = 0
    for (let i = 0; i < 20; i++) state = edit(state, 6, 6, 'x')
    expect(definitionOf(state, 'a')?.target).toBe('x.png')
    expect(definitionReads.lines).toBeLessThanOrEqual(20)
  })
})
