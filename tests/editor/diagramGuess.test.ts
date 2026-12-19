// P9.3-T91: the guessed height of a diagram that was never drawn (ISC-1523). The heights are what the
// gallery's diagrams drew to in Chromium at a column of 969 px, in the order of the file.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { guessDiagramHeight } from '@/editor/livePreview/blocks/diagramGuess'

const DRAWN = [
  107, 395, 1091, 442, 402, 424, 555, 360, 392, 311, 207, 246, 216, 233, 597, 164, 529, 226, 143,
  445, 81, 371, 519, 496, 210, 435, 435, 450, 260, 727, 333, 266, 405, 346, 519, 519, 467, 675, 343,
  511, 573, 405, 457, 457, 1031, 1031, 331, 354, 203, 231, 435, 435, 125, 323, 550, 244, 629, 635,
]

const gallery = readFileSync('tests/fixtures/math-mermaid-gallery.md', 'utf8')
const codes = [...gallery.matchAll(/^```mermaid[^\n]*\n([\s\S]*?)^```/gm)].map((m) => m[1] ?? '')

describe('the guessed height of a diagram (ISC-1523)', () => {
  it('is off by less than half of what one height for all is off by', () => {
    expect(codes).toHaveLength(DRAWN.length)
    const error = (guess: (code: string) => number): number =>
      codes.reduce((sum, code, at) => sum + Math.abs(guess(code) - (DRAWN[at] ?? 0)), 0)
    const flat = error(() => 220)
    expect(flat).toBeGreaterThan(10_000)
    expect(error(guessDiagramHeight)).toBeLessThan(flat / 2)
  })

  it('looks past front matter, comments and blank lines', () => {
    const bare = 'flowchart TD\n  A --> B\n'
    const dressed = `---\ntitle: One\n---\n%% a note\n\n${bare}`
    expect(guessDiagramHeight(dressed)).toBe(guessDiagramHeight(bare))
  })

  it('grows with a flowchart and stays for a pie', () => {
    const rows = (n: number): string =>
      Array.from({ length: n }, (_, i) => `A --> B${i}`).join('\n')
    expect(guessDiagramHeight(`flowchart TD\n${rows(20)}`)).toBeGreaterThan(
      guessDiagramHeight(`flowchart TD\n${rows(3)}`),
    )
    expect(guessDiagramHeight('pie\n"a": 1')).toBe(
      guessDiagramHeight(`pie\n${'"a": 1\n'.repeat(9)}`),
    )
  })

  it('has a height for nothing at all', () => {
    expect(guessDiagramHeight('')).toBeGreaterThan(0)
  })
})
