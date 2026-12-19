// P9.1-T72 follow-up: the minimap's shade is clearly seen in every theme (ISC-938).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseColor, toOklchString, type Rgb } from '@/lib/color'

const encode = (c: number): number =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055
const decode = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/** A translucent color laid over an opaque one, mixed in gamma-encoded sRGB as the page does. */
function over(top: Rgb, ground: Rgb): Rgb {
  const mix = (at: 0 | 1 | 2): number =>
    decode(encode(ground.linear[at]) * (1 - top.alpha) + encode(top.linear[at]) * top.alpha)
  return { linear: [mix(0), mix(1), mix(2)], alpha: 1 }
}

const lightness = (color: Rgb): number => Number(/oklch\(([\d.]+)/.exec(toOklchString(color))?.[1])

function token(theme: string, name: string): Rgb {
  const file = readFileSync(resolve('src/styles/themes', `${theme}.css`), 'utf8')
  const value = new RegExp(`--${name}:\\s*([^;]+);`).exec(file)?.[1]
  if (value === undefined) throw new Error(`${theme} has no --${name}`)
  return parseColor(value)
}

describe('the shade over the minimap (ISC-938, refined by ISC-1469)', () => {
  const change = (theme: string): number => {
    const ground = token(theme, 'background')
    return lightness(over(token(theme, 'minimap-shade'), ground)) - lightness(ground)
  }

  it.each(['dark', 'fjord', 'monochrome', 'moss'])(
    'is a visibly lighter translucent patch (22% alpha) in %s',
    (theme) => {
      expect(token(theme, 'minimap-shade').alpha).toBeCloseTo(0.22, 4)
      expect(change(theme)).toBeGreaterThanOrEqual(0.15)
    },
  )

  it('is a visibly lighter translucent patch (28% alpha) on pure-black onyx', () => {
    expect(token('onyx', 'minimap-shade').alpha).toBeCloseTo(0.28, 4)
    expect(change('onyx')).toBeGreaterThanOrEqual(0.2)
  })

  it('is a visibly darker translucent patch in light (15%) and sepia (16%)', () => {
    expect(token('light', 'minimap-shade').alpha).toBeCloseTo(0.15, 4)
    expect(token('sepia', 'minimap-shade').alpha).toBeCloseTo(0.16, 4)
    expect(change('light')).toBeLessThanOrEqual(-0.07)
    expect(change('sepia')).toBeLessThanOrEqual(-0.07)
  })
})
