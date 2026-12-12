/**
 * The four formats a theme color is shown and written in (P9.3-T10, ISC-1237): hex, RGB, HSL and
 * OKLCH. Every 8-bit sRGB color, with and without alpha, is written in each format and read back
 * as the same color; and every text the writers make is one a theme file accepts.
 */
import { describe, expect, it } from 'vitest'
import {
  formatColor,
  parseColor,
  toHexString,
  toHslString,
  toRgbString,
  tryParseColor,
  withOpacity,
} from '@/lib/color'
import { COLOR_FORMATS, type ColorFormat } from '@/lib/settings'
import { checkThemeColor } from '@/lib/themeFile'

/** A small seeded generator (mulberry32), so a failure can be reproduced from the numbers printed. */
function seeded(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const byte = (n: number): string => n.toString(16).padStart(2, '0')
const hexOf = (r: number, g: number, b: number, a = 255): string =>
  `#${byte(r)}${byte(g)}${byte(b)}${a === 255 ? '' : byte(a)}`

const EDGES = [0, 1, 2, 127, 128, 253, 254, 255]
const ALPHAS = [255, 254, 128, 127, 3, 2, 1, 0]

/** Every combination of the edge values, with every edge alpha: the corners of the cube. */
const CORNERS: string[] = EDGES.flatMap((r) =>
  EDGES.flatMap((g) => EDGES.flatMap((b) => ALPHAS.map((a) => hexOf(r, g, b, a)))),
)
/** Every grey, and every grey with one channel a step off: where hue and saturation are fragile. */
const GREYS: string[] = Array.from({ length: 256 }, (_, v) => v).flatMap((v) => [
  hexOf(v, v, v),
  hexOf(Math.min(255, v + 1), v, v),
  hexOf(v, Math.min(255, v + 1), v),
  hexOf(v, v, Math.min(255, v + 1)),
  hexOf(v, v, Math.max(0, v - 1), 128),
])
const next = seeded(20261212)
const RANDOM: string[] = Array.from({ length: 4000 }, () => {
  const [r, g, b] = [0, 0, 0].map(() => Math.floor(next() * 256)) as [number, number, number]
  return hexOf(r, g, b, next() < 0.5 ? 255 : Math.floor(next() * 256))
})
const SAMPLE = [...CORNERS, ...GREYS, ...RANDOM]

/** The color as the 8-bit hex the page would paint, with its 8-bit alpha. */
const eightBit = (text: string): string => toHexString(parseColor(text))

const SHAPES: Record<Exclude<ColorFormat, 'hex' | 'oklch'>, [RegExp, RegExp]> = {
  rgb: [
    /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/,
    /^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (?:0|0\.\d{1,3})\)$/,
  ],
  hsl: [
    /^hsl\(\d{1,3}(?:\.\d{1,3})?, \d{1,3}(?:\.\d{1,3})?%, \d{1,3}(?:\.\d{1,3})?%\)$/,
    /^hsla\(\d{1,3}(?:\.\d{1,3})?, \d{1,3}(?:\.\d{1,3})?%, \d{1,3}(?:\.\d{1,3})?%, (?:0|0\.\d{1,3})\)$/,
  ],
}

describe('ISC-1237: every format parses back to the same 8-bit color', () => {
  it('has a sample worth trusting: corners, greys and random colors, opaque and translucent', () => {
    expect(SAMPLE.length).toBeGreaterThan(6000)
    expect(SAMPLE.some((c) => c.length === 9)).toBe(true)
    expect(SAMPLE.some((c) => c.length === 7)).toBe(true)
  })

  for (const format of COLOR_FORMATS) {
    it(`${format}: the whole sample comes back as the same hex, alpha included`, () => {
      const lost: string[] = []
      for (const hex of SAMPLE) {
        const text = formatColor(hex, format)
        if (eightBit(text) !== hex) lost.push(`${hex} -> ${text} -> ${eightBit(text)}`)
      }
      expect(lost.slice(0, 5)).toEqual([])
    })
  }

  it('writes RGB as rgb(r, g, b), or rgba(r, g, b, a) when alpha is below 1, and HSL likewise', () => {
    const wrong: string[] = []
    for (const hex of SAMPLE) {
      const color = parseColor(hex)
      const opaque = color.alpha >= 1
      for (const [format, write] of [
        ['rgb', toRgbString],
        ['hsl', toHslString],
      ] as const) {
        const text = write(color)
        const [plain, translucent] = SHAPES[format]
        if (!(opaque ? plain : translucent).test(text)) wrong.push(`${hex} ${format}: ${text}`)
      }
    }
    expect(wrong.slice(0, 5)).toEqual([])
  })

  it('writes an HSL hue below 360, never 360 itself', () => {
    for (const hex of SAMPLE) {
      const hue = Number.parseFloat(toHslString(parseColor(hex)).split('(')[1] ?? '')
      expect(hue, hex).toBeGreaterThanOrEqual(0)
      expect(hue, hex).toBeLessThan(360)
    }
  })

  it('writes only text a theme file accepts, in every format', () => {
    const refused: string[] = []
    for (const hex of SAMPLE.filter((_, at) => at % 7 === 0)) {
      for (const format of COLOR_FORMATS) {
        const text = formatColor(hex, format)
        if (!checkThemeColor(text).ok) refused.push(`${format}: ${text}`)
      }
    }
    expect(refused.slice(0, 5)).toEqual([])
  })

  it('keeps whole numbers where it can, so a plain color reads plainly', () => {
    expect(toRgbString(parseColor('#ff8800'))).toBe('rgb(255, 136, 0)')
    expect(toRgbString(parseColor('#ff880080'))).toBe('rgba(255, 136, 0, 0.502)')
    expect(toHslString(parseColor('#ff0000'))).toBe('hsl(0, 100%, 50%)')
    expect(toHslString(parseColor('#00000000'))).toBe('hsla(0, 0%, 0%, 0)')
    expect(toHslString(parseColor('#808080'))).toBe('hsl(0, 0%, 50.196%)')
  })

  it('clamps a color outside sRGB into range when writing RGB and HSL', () => {
    const wild = parseColor('oklch(0.9 0.4 150)')
    expect(toRgbString(wild)).toMatch(SHAPES.rgb[0])
    expect(toHslString(wild)).toMatch(SHAPES.hsl[0])
  })
})

describe('formatColor and withOpacity in RGB and HSL', () => {
  it('leaves a color already in the format exactly as written, whatever its form', () => {
    expect(formatColor('rgb(255 136 0)', 'rgb')).toBe('rgb(255 136 0)')
    expect(formatColor('  RGBA(1, 2, 3, 0.5) ', 'rgb')).toBe('RGBA(1, 2, 3, 0.5)')
    expect(formatColor('hsl(30deg 100% 50% / 50%)', 'hsl')).toBe('hsl(30deg 100% 50% / 50%)')
    expect(formatColor('hsla(30, 100%, 50%, 0.5)', 'hsl')).toBe('hsla(30, 100%, 50%, 0.5)')
  })

  it('converts between every pair of formats within one 8-bit step', () => {
    const forms = ['#336699', 'rgb(51, 102, 153)', 'hsl(210, 50%, 40%)', 'oklch(0.5 0.08 250)']
    for (const from of forms)
      for (const to of COLOR_FORMATS) {
        const made = formatColor(from, to)
        const a = eightBit(from)
        const b = eightBit(made)
        const far = [1, 3, 5].map((at) =>
          Math.abs(
            Number.parseInt(a.slice(at, at + 2), 16) - Number.parseInt(b.slice(at, at + 2), 16),
          ),
        )
        expect(Math.max(...far), `${from} to ${to}: ${made}`).toBeLessThanOrEqual(1)
      }
  })

  it('returns what it cannot read unchanged', () => {
    for (const format of COLOR_FORMATS) {
      expect(formatColor('red', format)).toBe('red')
      expect(formatColor('rgb(300, 0, 0)', format === 'rgb' ? 'hex' : format)).toBe(
        'rgb(300, 0, 0)',
      )
      expect(formatColor('hsl(1, 2, 3)', format === 'hsl' ? 'hex' : format)).toBe('hsl(1, 2, 3)')
    }
  })

  it('changes only the opacity, in each format', () => {
    const color = parseColor('#336699')
    expect(withOpacity(color, 0.5, 'hex')).toBe('#33669980')
    expect(withOpacity(color, 0.5, 'rgb')).toBe('rgba(51, 102, 153, 0.5)')
    expect(withOpacity(color, 0.5, 'hsl')).toBe('hsla(210, 50%, 40%, 0.5)')
    expect(withOpacity(color, 0.5, 'oklch')).toMatch(/^oklch\(.* \/ 0\.5\)$/)
    expect(withOpacity(color, 1, 'rgb')).toBe('rgb(51, 102, 153)')
    expect(withOpacity(color, 1, 'hsl')).toBe('hsl(210, 50%, 40%)')
  })

  it('reads the space form and the comma form, with and without alpha, as one color', () => {
    const same = [
      'rgb(51, 102, 153)',
      'rgb(51 102 153)',
      'rgba(51, 102, 153, 1)',
      'rgb(51 102 153 / 100%)',
      'rgb(20%, 40%, 60%)',
    ]
    expect(new Set(same.map(eightBit)).size).toBe(1)
    const sameHsl = ['hsl(210, 50%, 40%)', 'hsl(210 50% 40%)', 'hsla(210deg, 50%, 40%, 1)']
    expect(new Set(sameHsl.map(eightBit)).size).toBe(1)
    expect(tryParseColor('rgb(51 102 153 / 0.5)')?.alpha).toBe(0.5)
    expect(tryParseColor('hsl(210 50% 40% / 50%)')?.alpha).toBe(0.5)
  })
})
