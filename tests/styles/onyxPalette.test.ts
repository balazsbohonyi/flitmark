// ISC-1189: Onyx's page is pure black and its chrome is near-black and apart from it. The token set,
// the gamut and the contrast floors are held for every theme file by `themes.test.ts`.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { declarationsOf, resolveToken } from '@/lib/builtinThemes'
import { parseColor, toHexString, toOklchString } from '@/lib/color'

const css = readFileSync(resolve(import.meta.dirname, '../../src/styles/themes/onyx.css'), 'utf8')
const tokens = declarationsOf(css)

const value = (token: string): string => {
  const found = resolveToken(tokens, token)
  if (found === undefined) throw new Error(`no ${token}`)
  return found
}

const oklchOf = (token: string): { lightness: number; chroma: number } => {
  const [, lightness, chroma] =
    /^oklch\(\s*([\d.]+)\s+([\d.]+)/.exec(toOklchString(parseColor(value(token)))) ?? []
  return { lightness: Number(lightness), chroma: Number(chroma) }
}

describe('Onyx surfaces (ISC-1189)', () => {
  it('has a pure black page', () => {
    expect(toHexString(parseColor(value('background')))).toBe('#000000')
  })

  it.each(['titlebar', 'sidebar', 'statusbar'])(
    'has a near-black %s that differs from the page',
    (token) => {
      expect(oklchOf(token).lightness).toBeLessThanOrEqual(0.18)
      expect(value(token)).not.toBe(value('background'))
      expect(oklchOf(token).lightness).toBeGreaterThan(oklchOf('background').lightness)
    },
  )

  it('has a tab strip a step lighter than the other chrome, so the selected tab (the page) stands out (ISC-1281)', () => {
    const strip = oklchOf('tabstrip').lightness
    // Still dark, and apart from the page.
    expect(strip).toBeLessThanOrEqual(0.24)
    expect(strip).toBeGreaterThan(oklchOf('background').lightness)
    // Lighter than titlebar, sidebar and statusbar by at least 0.05, and the 0.18 it had after T17 by 0.03.
    for (const token of ['titlebar', 'sidebar', 'statusbar'])
      expect(strip - oklchOf(token).lightness, token).toBeGreaterThanOrEqual(0.05)
    expect(strip).toBeGreaterThanOrEqual(0.21)
    expect(value('tab-active')).toBe(value('background'))
  })

  it('has code lighter than the 0.19 and 0.30 of T17, so inline code shows on the black page (ISC-1280)', () => {
    expect(oklchOf('syntax-code-background').lightness).toBeGreaterThanOrEqual(0.22)
    expect(oklchOf('syntax-code-border').lightness).toBeGreaterThanOrEqual(0.34)
    // The border stays apart from the fill, which stays apart from the page.
    expect(oklchOf('syntax-code-border').lightness).toBeGreaterThan(
      oklchOf('syntax-code-background').lightness,
    )
    // Inline code and code blocks draw with the same two tokens, so both follow.
    for (const file of [
      'src/editor/livePreview/theme.ts',
      'src/editor/livePreview/blocks/theme.ts',
    ]) {
      const source = readFileSync(resolve(import.meta.dirname, '../..', file), 'utf8')
      expect(source, file).toContain('var(--syntax-code-background)')
      expect(source, file).toContain('var(--syntax-code-border)')
    }
  })

  it('keeps surfaces, borders and text neutral gray, with no tint', () => {
    const neutral = [
      'background',
      'foreground',
      'card',
      'popover',
      'secondary',
      'muted',
      'muted-foreground',
      'accent',
      'border',
      'input',
      'tooltip',
      'sidebar',
      'sidebar-foreground',
      'sidebar-accent',
      'sidebar-border',
      'titlebar',
      'tabstrip',
      'tab-separator',
      'statusbar',
      'handle',
      'table-stripe',
      'sticky-background',
      'checkbox-background',
      'syntax-code-background',
      'syntax-code-border',
    ]
    expect(neutral.filter((token) => oklchOf(token).chroma > 0.002)).toEqual([])
  })

  it('has a blue primary', () => {
    const [, hue] = /oklch\([\d.]+\s+[\d.]+\s+([\d.]+)/.exec(value('primary')) ?? []
    expect(Number(hue)).toBeGreaterThanOrEqual(235)
    expect(Number(hue)).toBeLessThanOrEqual(270)
  })
})
