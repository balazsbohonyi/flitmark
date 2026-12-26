// @vitest-environment node
// P9.3-T91: the heights of the preview minimap, worked out from the text (ISC-1516, ISC-1519,
// ISC-1520). The letters here are all one width, so rows can be counted by hand; how near the
// heights come to a drawn page is the real browser's to show.
import { ChangeSet, Text } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { PageHeights, type Face, type PageMetrics } from '@/editor/minimapHeights'

const face = (size: number): Face => ({ size, widthOf: () => 0.5 })
/** Body text of 16 px in rows of 20 and letters of 8 px, 40 of them to a row. */
const metrics: PageMetrics = {
  key: 'test',
  room: 320,
  wrap: true,
  line: 20,
  body: face(16),
  letter: 8,
  strong: face(16),
  code: face(16),
  codeEdge: 0,
  headings: [40, 36, 32, 28, 24, 20].map((row) => ({ face: face(32), row, above: 4 })),
  block: { face: face(16), row: 18, above: 10, below: 12, sides: 80 },
  math: true,
  mermaid: true,
}
const textOf = (lines: readonly string[]): Text => Text.of([...lines])
const all = (heights: PageHeights): number[] =>
  Array.from({ length: heights.lines }, (_, at) => heights.topOf(at + 1) - heights.topOf(at))
const of = (...lines: string[]): number[] => all(PageHeights.of(textOf(lines), metrics))
const sum = (list: readonly number[]): number => list.reduce((total, one) => total + one, 0)

describe('how tall the minimap has a line (ISC-1516)', () => {
  it('counts the rows a line wraps into, breaking after a blank', () => {
    expect(of('short', '', 'a'.repeat(41), `${'a'.repeat(30)} ${'b'.repeat(30)}`)).toEqual([
      20, 20, 40, 40,
    ])
  })

  it('leaves out what the page hides', () => {
    const shown = 'a'.repeat(38)
    expect(of(`**${shown}**`, `[${shown}](https://example.com/a/long/address)`)).toEqual([20, 20])
    expect(of(`<b>${shown}</b>`, `\\*${shown}`, `\`${shown}\``)).toEqual([20, 20, 20])
    expect(of(`a_b ${shown}`)).toEqual([40])
  })

  it('has headings by their level, wrapped in their own font', () => {
    expect(of('# One', '###### Six', `## ${'a'.repeat(21)}`)).toEqual([44, 24, 76])
    expect(of('Title', '=====', 'Title', '-----')).toEqual([44, 20, 40, 20])
  })

  it('has code in its own rows, with room around the block', () => {
    expect(of('```js', 'x', 'a'.repeat(31), '```', 'after')).toEqual([28, 18, 36, 30, 20])
    // One that is never closed goes on to the end.
    expect(of('~~~', '# no heading')).toEqual([28, 30])
  })

  it('has a table as tall as its rows, and wraps cells that share a narrow page', () => {
    const narrow = of('| a | b |', '| - | - |', '| c | d |', '', 'after')
    expect(narrow.slice(3)).toEqual([20, 20])
    expect(sum(narrow.slice(0, 3))).toBeGreaterThan(70)
    const cell = 'word '.repeat(12)
    const wide = of('| a | b |', '| - | - |', `| ${cell} | ${cell} |`)
    expect(sum(wide)).toBeGreaterThan(sum(narrow.slice(0, 3)) + 50)
  })

  it('has a table row taller by a row of text for each <br> of its fullest cell (ISC-1680)', () => {
    const one = sum(of('| a | b |', '| - | - |', '| c | d |'))
    const three = sum(of('| a | b |', '| - | - |', '| c<br>c | d<br class="x">d<br/>d |'))
    expect(three - one).toBeCloseTo(2 * 0.95 * 20)
  })

  it('has a row of room below a list that something follows directly', () => {
    expect(of('- one', '# Next')).toEqual([40, 44])
    expect(of('- one', '', '# Next')).toEqual([20, 20, 44])
  })

  it('has a diagram and a formula as one block, when they are drawn', () => {
    const source = ['```mermaid', 'pie', '"a": 1', '```']
    expect(sum(of(...source))).toBeCloseTo(371)
    expect(sum(of('$$', 'x', 'y', '$$'))).toBeCloseTo(84)
    expect(sum(of('$$x$$'))).toBeCloseTo(56)
    expect(of('$$', 'never closed')).toEqual([20, 20])
    const off = { ...metrics, math: false, mermaid: false }
    expect(all(PageHeights.of(textOf(source), off))).toEqual([28, 18, 18, 30])
  })
})

describe('heights and places (ISC-1520)', () => {
  const heights = PageHeights.of(textOf(['a', '# b', 'c', 'd']), metrics)

  it('finds the line at a height, and back', () => {
    expect(heights.total).toBe(104)
    expect([0, 19, 20, 63, 64, 103, 500].map((at) => heights.lineAt(at))).toEqual([
      0, 0, 1, 1, 2, 3, 3,
    ])
    for (const at of [0, 5, 20, 42, 64, 99]) {
      expect(heights.heightOf(heights.placeOf(at))).toBeCloseTo(at)
    }
    expect(heights.placeOf(500)).toBe(4)
    expect(heights.heightOf(4)).toBe(104)
  })

  it('takes the height of a block, and is the same when that changes nothing', () => {
    const block = { first: 2, last: 3, height: 100 }
    const changed = heights.withBlocks([block])
    expect(all(changed)).toEqual([20, 50, 50, 20])
    expect(changed.withBlocks([block])).toBe(changed)
    expect(all(heights)).toEqual([20, 44, 20, 20])
  })
})

describe('heights after an edit (ISC-1519)', () => {
  /** A small generator with a seed, so a failure can be run again. */
  const random = (seed: number) => (): number => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return seed / 4_294_967_296
  }
  const PIECES = [
    '',
    '',
    'text',
    'a longer line of text that wraps into rows on this page',
    '# heading',
    '- item',
    '  - [ ] nested',
    '> quote',
    '---',
    '===',
    '```',
    '```mermaid',
    '~~~',
    '$$',
    '$$x$$',
    '| a | b |',
    '| - | - |',
    '...',
  ]

  it('are those of the same text opened anew, whatever is edited', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed * 7919)
      const pick = (): string => PIECES[Math.floor(next() * PIECES.length)] ?? ''
      const some = (most: number): string[] =>
        Array.from({ length: Math.floor(next() * most) + 1 }, pick)
      let doc = textOf([...(seed % 3 === 0 ? ['---', 'a: 1', '---'] : []), ...some(40)])
      let heights = PageHeights.of(doc, metrics)
      for (let step = 0; step < 40; step++) {
        const specs = Array.from({ length: next() < 0.2 ? 2 : 1 }, () => {
          const from = Math.floor(next() * (doc.length + 1))
          const to = Math.min(doc.length, from + Math.floor(next() ** 3 * 60))
          const insert = next() < 0.3 ? '' : next() < 0.5 ? pick() : some(4).join('\n')
          return { from, to: next() < 0.5 ? from : to, insert }
        }).sort((a, b) => a.from - b.from)
        const apart = specs.length === 2 && (specs[0]?.to ?? 0) >= (specs[1]?.from ?? 0)
        const changes = ChangeSet.of(apart ? specs.slice(0, 1) : specs, doc.length, '\n')
        const before = doc
        doc = changes.apply(doc)
        heights = heights.edited(before, changes, doc).heights
        expect(
          all(heights),
          `seed ${String(seed)}, step ${String(step)}\n${doc.toString()}`,
        ).toEqual(all(PageHeights.of(doc, metrics)))
      }
    }
  })

  it('read again only the lines around it', () => {
    const doc = textOf(
      Array.from({ length: 5000 }, (_, at) => (at % 2 ? '' : `line ${String(at)}`)),
    )
    const at = doc.line(2501).from
    const changes = ChangeSet.of({ from: at, insert: 'x' }, doc.length)
    const { first, last } = PageHeights.of(doc, metrics).edited(doc, changes, changes.apply(doc))
    expect(first).toBeGreaterThan(2495)
    expect(last).toBeLessThan(2505)
  })
})
