// @vitest-environment jsdom
/**
 * The UI type scale (P9.3-T3, ISC-1196, ISC-1199): every size the chrome uses is `--ui-font-size`
 * times a ratio, 13px by default, so `ui.fontSize` can move all of it; and nothing in the document
 * (editor, code, minimap, preset preview) reads that variable.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp, h } from 'vue'
import { documentFontVariables } from '@/editor/documentFonts'
import { FONT_PRESETS } from '@/lib/fontPresets'
import PresetSpecimen from '@/features/settings/PresetSpecimen.vue'

const root = resolve(import.meta.dirname, '../..')
const tokens = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8').replace(/\r\n/g, '\n')

/** The sizes of the scale, in px for a given `--ui-font-size`, read from the CSS as written. */
function scale(uiSize: number): Map<string, number> {
  const sizes = new Map<string, number>()
  for (const m of tokens.matchAll(
    /--text-([a-z]+):\s*calc\(var\(--ui-font-size\)\s*\*\s*([\d.]+)\s*\/\s*([\d.]+)\);/g,
  )) {
    sizes.set(m[1] ?? '', (uiSize * Number(m[2])) / Number(m[3]))
  }
  return sizes
}

/** Every file under `dir` (relative to the repo root) with one of the extensions. */
function filesUnder(dir: string, exts: string[]): string[] {
  const found: string[] = []
  for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...filesUnder(path, exts))
    else if (exts.some((ext) => entry.name.endsWith(ext))) found.push(path)
  }
  return found
}

describe('the UI type scale (ISC-1196)', () => {
  it('has a default --ui-font-size of 13px', () => {
    expect(tokens).toMatch(/:root\s*\{[^}]*--ui-font-size:\s*13px;/)
  })

  it('gives the sizes the chrome had at 13px: 11, 12, 13, 14, 16 and 18, and 12.8 for the small button', () => {
    const at13 = scale(13)
    expect(Object.fromEntries(at13)).toEqual({
      micro: 11,
      xs: 12,
      compact: 12.8,
      chrome: 13,
      sm: 14,
      base: 16,
      lg: 18,
    })
  })

  it('moves every size with --ui-font-size, by the same ratio', () => {
    for (const ui of [11, 16]) {
      for (const [name, px] of scale(ui)) {
        expect(px / ui, name).toBeCloseTo((scale(13).get(name) ?? 0) / 13, 10)
      }
    }
    expect(scale(11).get('base')).toBeCloseTo(13.54, 2)
    expect(scale(16).get('lg')).toBeCloseTo(22.15, 2)
  })

  it('defines no size of the scale as a fixed length', () => {
    const block = /@theme\s*\{([\s\S]*?)\n\}/.exec(tokens)?.[1] ?? ''
    const sizes = [...block.matchAll(/^\s*--text-([a-z]+):\s*([^;]+);/gm)].filter(
      (m) => !String(m[1]).endsWith('line-height') && m[1] !== 'editor',
    )
    expect(sizes.length).toBeGreaterThanOrEqual(7)
    for (const m of sizes) expect(m[2], `--text-${String(m[1])}`).toContain('var(--ui-font-size)')
  })
})

describe('the document keeps its sizes (ISC-1199)', () => {
  it('is set from --doc-size and the preset, whatever --ui-font-size is', () => {
    const before = documentFontVariables()
    for (const ui of ['11px', '16px']) {
      document.documentElement.style.setProperty('--ui-font-size', ui)
      expect(documentFontVariables()).toEqual(before)
    }
    document.documentElement.style.removeProperty('--ui-font-size')
    expect(before['--doc-size']).toBe('17px')
  })

  it('has no editor file that reads the UI size or a size of the scale', () => {
    const offenders: string[] = []
    for (const file of filesUnder('src/editor', ['.ts'])) {
      const text = readFileSync(resolve(root, file), 'utf8')
      if (/--ui-font-size|var\(--text-/.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })

  // ISC-1198: the boxes round the text must grow with it. At 16px a fixed menu width cut the
  // shortcuts off ("Ctrl+Shif") and fixed-width buttons spilled their labels (found in pnpm dev).
  it('sizes the title-bar menu to its widest row and the file buttons to their label', () => {
    const menu = readFileSync(resolve(root, 'src/shell/TitleBarMenu.vue'), 'utf8')
    expect(menu).toMatch(/<DropdownMenuContent[^>]*class="w-max min-w-64"/s)
    const view = readFileSync(resolve(root, 'src/features/settings/SettingsView.vue'), 'utf8')
    expect(view).not.toMatch(/class="w-\[(?:10\.25|4\.5)rem\]"/)
  })

  it("draws the preset preview in the preset's own pixels, not the interface scale", () => {
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      render: () => h(PresetSpecimen, { preset: FONT_PRESETS.editorial, density: 'comfort' }),
    })
    app.mount(host)
    const size = (selector: string): string =>
      host.querySelector<HTMLElement>(selector)?.style.fontSize ?? ''
    const { size: base, headingScale, codeSize } = FONT_PRESETS.editorial
    expect(size('[data-font-preset-heading]')).toBe(
      `${String(Math.round(base * (headingScale[2] ?? 1) * 100) / 100)}px`,
    )
    expect(size('[data-font-preset-specimen]')).toBe(`${String(base)}px`)
    expect(size('[data-font-preset-code-block]')).toBe(`${String(codeSize)}px`)
    expect(host.innerHTML).not.toMatch(/--ui-font-size|text-(xs|sm|base|lg|chrome|micro|compact)\b/)
    app.unmount()
    host.remove()
  })
})
