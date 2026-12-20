/**
 * The colors of the file-type icons (ISC-1321): each hue has a light and a dark value picked by
 * `light-dark()`, a rule that sets the color of an icon of that hue, and no theme file is touched.
 * jsdom does not resolve `light-dark()`, so what a icon looks like in each scheme is checked in a
 * browser (ISC-1322).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FILE_ICON_HUES } from '@/features/tree/fileIcons'

// A Windows checkout can have CRLF line endings, as on the CI runner.
const css = readFileSync('src/styles/fileIcons.css', 'utf8').replace(/\r\n/g, '\n')

describe('the hue colors of the file icons (ISC-1321)', () => {
  it('has a light-dark() token for every hue, and none for another', () => {
    const tokens = [...css.matchAll(/--file-icon-([a-z]+):\s*light-dark\(([^;]+)\);/g)]
    expect(tokens.map((match) => match[1]).sort()).toEqual([...FILE_ICON_HUES].sort())
    for (const [, hue, pair] of tokens) {
      // Two colors: the one for a light theme, then the one for a dark theme.
      expect(pair?.split(',').length, hue).toBe(2)
    }
  })

  it('has one rule for every hue that sets the color from its token', () => {
    for (const hue of FILE_ICON_HUES) {
      expect(css, hue).toContain(`[data-file-hue='${hue}'] {\n  color: var(--file-icon-${hue});\n}`)
    }
    expect([...css.matchAll(/\[data-file-hue='([a-z]+)'\]/g)]).toHaveLength(FILE_ICON_HUES.length)
  })

  it('gives each hue a light value that differs from its dark value', () => {
    for (const [, hue, pair] of css.matchAll(/--file-icon-([a-z]+):\s*light-dark\(([^;]+)\);/g)) {
      const [light, dark] = (pair ?? '').split(',').map((value) => value.trim())
      expect(light, hue).not.toBe(dark)
    }
  })

  it('is read by the icon component, which is the only one to name a hue', () => {
    expect(readFileSync('src/features/tree/FileIcon.vue', 'utf8')).toContain(
      "import '@/styles/fileIcons.css'",
    )
  })
})
