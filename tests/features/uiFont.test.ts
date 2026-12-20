// @vitest-environment jsdom
/**
 * The interface font and size (P9.3-T4, ISC-1200 to ISC-1203): `ui.fontFamily` and `ui.fontSize` reach
 * the page as `--font-sans` and `--ui-font-size` on the root, change nothing of the document fonts,
 * and no chrome file sets a family of its own, so portaled surfaces follow the root. How they look in
 * a real window is in the ISA Verification.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { documentFontVariables } from '@/editor/documentFonts'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import {
  resetUiFont,
  UI_FONT_FALLBACK,
  UI_FONT_VARIABLES,
  uiFontStack,
  uiFontVariables,
} from '@/features/settings/uiFont'
import { resetSettings, settings } from '@/lib/settings'

const root = resolve(import.meta.dirname, '../..')
const rootStyle = (name: string): string => document.documentElement.style.getPropertyValue(name)

beforeEach(() => {
  resetSettings()
  resetSettingsState()
  resetUiFont()
})

afterEach(() => {
  resetSettings()
  resetSettingsState()
  resetUiFont()
})

describe('ISC-1200: the interface family', () => {
  it('keeps the family tokens.css declares when it is empty', () => {
    const tokens = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8')
    const declared = /--font-sans:\s*([^;]+);/.exec(tokens)?.[1]?.trim()
    expect(declared).toBe(UI_FONT_FALLBACK)
    expect(uiFontStack('')).toBe(UI_FONT_FALLBACK)
    expect(uiFontStack('   ')).toBe(UI_FONT_FALLBACK)
  })

  it('quotes a written family, expands a bundled name, and ends in the built-in stack', () => {
    expect(uiFontStack('Georgia')).toBe(`"Georgia", ${UI_FONT_FALLBACK}`)
    expect(uiFontStack('Inter')).toBe(`"Inter Variable", "Inter", ${UI_FONT_FALLBACK}`)
    expect(uiFontStack('"Segoe UI", Arial, sans-serif')).toBe(
      `"Segoe UI", "Arial", sans-serif, ${UI_FONT_FALLBACK}`,
    )
    // Nothing written is a CSS function or a way out of the declaration.
    expect(uiFontStack('var(--x)')).toBe(`"var(--x)", ${UI_FONT_FALLBACK}`)
  })

  it('is set on the root when the file changes, and goes back with the key removed', () => {
    applySettingsText('{ "ui": { "fontFamily": "Georgia", "fontSize": 15 } }')
    expect(rootStyle(UI_FONT_VARIABLES.family)).toBe(`"Georgia", ${UI_FONT_FALLBACK}`)
    expect(rootStyle(UI_FONT_VARIABLES.size)).toBe('15px')
    applySettingsText('{}')
    expect(rootStyle(UI_FONT_VARIABLES.family)).toBe(UI_FONT_FALLBACK)
    expect(rootStyle(UI_FONT_VARIABLES.size)).toBe('13px')
  })

  it('changes no document font', () => {
    const before = documentFontVariables()
    applySettingsText('{ "ui": { "fontFamily": "Georgia", "fontSize": 16 } }')
    expect(settings.ui.fontFamily).toBe('Georgia')
    expect(documentFontVariables()).toEqual(before)
    for (const name of Object.keys(before)) expect(rootStyle(name), name).not.toContain('Georgia')
  })
})

describe('ISC-1201: the interface size', () => {
  it('applies a size from 11 to 16 and keeps 13 for a refused one', () => {
    for (const size of [11, 16]) {
      applySettingsText(`{ "ui": { "fontSize": ${String(size)} } }`)
      expect(rootStyle(UI_FONT_VARIABLES.size)).toBe(`${String(size)}px`)
    }
    applySettingsText('{}')
    for (const refused of ['10', '17', '13.5', '"big"']) {
      applySettingsText(`{ "ui": { "fontSize": ${refused} } }`)
      expect(rootStyle(UI_FONT_VARIABLES.size), refused).toBe('13px')
    }
  })

  it('writes the variables for the settings it is given', () => {
    expect(uiFontVariables({ fontFamily: '', fontSize: 12 })).toEqual({
      '--font-sans': UI_FONT_FALLBACK,
      '--ui-font-size': '12px',
    })
  })
})

/** The source files that draw the window (not the document): they must not choose a family. */
function chromeFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(resolve(root, dir), { withFileTypes: true })) {
    const path = join(dir, entry.name).replaceAll('\\', '/')
    if (entry.isDirectory()) {
      // The editor draws the document. The preset code deals with the document fonts.
      if (path === 'src/editor' || path === 'src/features/fontPresets') continue
      out.push(...chromeFiles(path))
    } else if (/\.(vue|ts|css)$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('ISC-1203: menus, popovers, tooltips, dialogs, toasts and the palette follow the root', () => {
  // They are portaled to the body, so what they inherit is the root's `--font-sans` and size. That
  // holds as long as no chrome file names a family of its own. The files below do, each for a reason,
  // and each is pinned to the number of times it does, so one more in any of them is seen: tokens.css
  // declares the families, toasts.css points the library's toast at them, ThemeColors draws a token
  // name in monospace, the diagram panel has the diagram's font, the preset specimen and the font
  // rows draw a sample of a family, the preset stacks name the monospace stack (one per preset with a code stack of its own), and settings.ts holds
  // the setting's own key.
  const pinned: Readonly<Record<string, number>> = {
    'src/styles/tokens.css': 1,
    'src/styles/toasts.css': 1,
    'src/features/themes/ThemeColors.vue': 1,
    'src/features/diagramPanel/DiagramPanel.vue': 1,
    'src/features/settings/PresetSpecimen.vue': 4,
    'src/features/settings/FontPicker.vue': 1,
    'src/features/settings/SettingsView.vue': 1,
    'src/lib/fontPresets.ts': 8,
    'src/lib/settings.ts': 2,
  }
  const family = /font-family\s*:|\bfontFamily\s*:|\bfont-(?:serif|mono|\[)/g

  it('has no chrome file that sets a font-family of its own, beyond the pinned ones', () => {
    const found: Record<string, number> = {}
    for (const file of chromeFiles('src')) {
      const count = (readFileSync(resolve(root, file), 'utf8').match(family) ?? []).length
      if (count > 0) found[file] = count
    }
    expect(found).toEqual(pinned)
  })

  // vue-sonner sets its own family (ui-sans-serif) and 13px on a toast; found in pnpm dev, where a toast
  // stayed in the system font while the rest of the window changed.
  it("points the toasts at the interface family and the type scale, over the library's own", () => {
    const css = readFileSync(resolve(root, 'src/styles/toasts.css'), 'utf8')
    expect(css).toMatch(
      /\[data-sonner-toaster\]\[data-sonner-toaster\]\s*\{[^}]*font-family:\s*var\(--font-sans\)/,
    )
    expect(css).toMatch(
      /\[data-sonner-toast\]\[data-sonner-toast\]\s*\{[^}]*font-size:\s*var\(--text-chrome\)/,
    )
  })

  it('leaves no font-family on the html or body rules', () => {
    const tokens = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8')
    expect(tokens).not.toMatch(/(?:html|body)[^{]*\{[^}]*font-family/)
  })
})
