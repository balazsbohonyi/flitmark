/**
 * ISC-55: blockquotes render styled, with the `>` hidden away from the caret.
 * ISC-1634, ISC-1635: one bar for each quote a line is in, wherever the caret is.
 */
import { describe, expect, it } from 'vitest'
import { scanPreview } from '@/editor/livePreview/scan'
import { hidden, lineClasses, rendered, scanAll, stateOf } from '../helpers/preview'

const doc = '> quote\n> > nested\n> more\n\nafter'

describe('blockquotes', () => {
  it('styles every line of the quote exactly once, nested lines included', () => {
    const state = stateOf(doc)
    expect(lineClasses(state, scanAll(state))).toEqual([
      '1: cm-md-quote',
      '2: cm-md-quote',
      '3: cm-md-quote',
    ])
  })

  it('styles a lazy continuation line, which has no marker', () => {
    const state = stateOf('> quote\ncontinued\n\nafter')
    expect(lineClasses(state, scanAll(state))).toEqual(['1: cm-md-quote', '2: cm-md-quote'])
  })

  it('hides the markers and the blank after each away from the caret', () => {
    const state = stateOf(doc)
    expect(rendered(state, scanAll(state))).toBe('quote\nnested\nmore\n\nafter')
  })

  it('shows the markers of the caret line only', () => {
    const state = stateOf(doc, doc.indexOf('nested') + 2)
    expect(rendered(state, scanAll(state))).toBe('quote\n> > nested\nmore\n\nafter')
  })

  it('shows the markers with the caret at either end of the line', () => {
    const start = stateOf(doc, 8)
    const end = stateOf(doc, 18)
    for (const state of [start, end]) {
      expect(rendered(state, scanAll(state))).toBe('quote\n> > nested\nmore\n\nafter')
    }
  })

  it('draws a line of marks alone as a blank line, at any depth and with blanks after it (ISC-1678)', () => {
    const state = stateOf('> a\n>\n> > b\n> >  \n>>\n> > c\n\nafter')
    expect(rendered(state, scanAll(state))).toBe('a\n\nb\n\n\nc\n\nafter')
  })

  it('shows the marks of a blank line with the caret on it, and no other (ISC-1678)', () => {
    const text = '> a\n>\n> b\n>\n> c\n\nafter'
    for (const caret of [4, 5]) {
      const state = stateOf(text, caret)
      expect(rendered(state, scanAll(state))).toBe('a\n>\nb\n\nc\n\nafter')
    }
  })

  it('hides the marks in code too, and keeps the indentation of the code (ISC-1678)', () => {
    const text = '> ```js\n> if (a)\n>     b()\n>\n> c()\n> ```\n\nafter'
    const state = stateOf(text)
    expect(rendered(state, scanAll(state))).toBe('```js\nif (a)\n    b()\n\nc()\n```\n\nafter')
    const on = stateOf(text, text.indexOf('b()'))
    expect(rendered(on, scanAll(on))).toContain('\n>     b()\n\n')
  })

  /** How many bars each line has, 0 for a line in no quote. */
  const bars = (text: string, caret?: number): number[] => {
    const state = stateOf(text, caret)
    const lines = scanAll(state).filter((item) => item.type === 'line')
    return Array.from({ length: state.doc.lines }, (_, at) => {
      const from = state.doc.line(at + 1).from
      return Math.max(0, ...lines.map((item) => (item.from === from ? (item.quotes ?? 0) : 0)))
    })
  }

  it('counts a bar for every quote a line is in', () => {
    // `> more` goes on with the paragraph of the nested quote, as on GitHub.
    expect(bars(doc)).toEqual([1, 2, 2, 0, 0])
    expect(bars('> a\n>\n> > b\n> >\n> > > c\n\nend')).toEqual([1, 1, 2, 2, 3, 0, 0])
    expect(bars(`${'> '.repeat(7)}deep\n\nend`)).toEqual([7, 0, 0])
    // A lazy line has no mark and is in the quote all the same.
    expect(bars('> > a\nlazy\n\nend')).toEqual([2, 2, 0, 0])
    expect(bars('> - a\n>   > b\n\nend')).toEqual([1, 2, 0, 0])
    expect(bars('> [!NOTE]\n> a\n>\n> > b\n\nend')).toEqual([1, 1, 1, 2, 0, 0])
  })

  it('keeps the bars of every line wherever the caret is', () => {
    const text = '> a\n> > b\n> > > c\n\nend'
    for (let caret = 0; caret <= text.length; caret++)
      expect(bars(text, caret)).toEqual([1, 2, 3, 0, 0])
  })

  it('counts them in a part of a long quote as in the whole', () => {
    const text = Array.from({ length: 50 }, (_, at) => `> > line ${String(at)}`).join('\n')
    const state = stateOf(text)
    const from = state.doc.line(20).from
    const lines = scanPreview(state, [
      { from, to: from + 3 },
      { from: from + 4, to: state.doc.line(22).to },
    ]).filter((item) => item.type === 'line')
    expect(lines.map((item) => [state.doc.lineAt(item.from).number, item.quotes])).toEqual([
      [20, 2],
      [21, 2],
      [22, 2],
    ])
  })

  it('does not style a `>` in the middle of a paragraph', () => {
    const state = stateOf('a > b\n\nend')
    expect(lineClasses(state, scanAll(state))).toEqual([])
    expect(hidden(scanAll(state))).toEqual([])
  })

  it('never hides across a line break', () => {
    const state = stateOf(doc)
    for (const [from, to] of hidden(scanAll(state))) {
      expect(state.doc.sliceString(from, to)).not.toContain('\n')
    }
  })
})
