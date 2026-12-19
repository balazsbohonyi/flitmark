/**
 * The light card under a standalone SVG in a dark theme (Phase 9.3, T85: ISC-1476). jsdom knows no
 * `light-dark()`, so this reads the rules; what they paint is checked in a browser (ISC-1482).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { contrast, parseColor } from '@/lib/color'

const css = readFileSync('src/styles/svg.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const themes = readdirSync('src/styles/themes').filter((name) => name.endsWith('.css'))

describe('the card under a standalone SVG (ISC-1476)', () => {
  it('is light where the color scheme is dark, and not there where it is light', () => {
    const [, light, dark] = /--svg-card:\s*light-dark\(([^,]+),\s*([^)]+)\)/.exec(css) ?? []
    expect(light).toBe('transparent')
    // The text of the charts the owner reported, which was 1.7:1 on black.
    expect(contrast(parseColor('#333333'), parseColor(dark ?? ''))).toBeGreaterThan(10)
  })

  it('paints the card and its edge with that color alone, and the edge takes no room', () => {
    const card = /\.cm-md-svg-card \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(card).toContain('background-color: var(--svg-card)')
    expect(card).toMatch(/box-shadow: 0 0 0 \d+px var\(--svg-card\)/)
    expect(card).not.toMatch(/padding|border:|margin/)
  })

  it('keeps the picture itself in the light scheme', () => {
    expect(css).toMatch(/\.cm-md-svg-card img \{\s*color-scheme: light;\s*\}/)
  })

  it('follows the color scheme, which every theme sets, and adds no theme token', () => {
    expect(themes).toHaveLength(7)
    for (const name of themes) {
      const theme = readFileSync(`src/styles/themes/${name}`, 'utf8')
      expect(theme, name).toMatch(/color-scheme: (?:light|dark);/)
      expect(theme, name).not.toContain('svg-card')
    }
    expect(readFileSync('src/lib/themeTokens.ts', 'utf8')).not.toContain('svg-card')
  })

  it('is loaded by the app', () => {
    expect(readFileSync('src/main.ts', 'utf8')).toContain("import './styles/svg.css'")
  })
})
