// @vitest-environment jsdom
/**
 * The preview of a font preset (P9.3-T6, ISC-1211 to ISC-1213): a page of readable English with an H1,
 * an H2, a list and a TypeScript block, set in the preset's own fonts, sizes, line heights and heading
 * scale, with its code colored by the theme's syntax tokens. How it looks in the real window is the
 * owner's (ISC-1214); the real-browser colors in two themes are in the ISA Verification.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'
import PresetSpecimen from '@/features/settings/PresetSpecimen.vue'
import { resetUiFont, updateUiFont } from '@/features/settings/uiFont'
import { FONT_PRESET_IDS, FONT_PRESETS, type FontPreset } from '@/lib/fontPresets'
import { resetSettings, settings } from '@/lib/settings'

const root = resolve(import.meta.dirname, '../..')
const mounted: { app: App; host: HTMLElement }[] = []

function mountSpecimen(preset: FontPreset): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(PresetSpecimen, { preset }) })
  app.mount(host)
  mounted.push({ app, host })
  return host
}

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  resetSettings()
  resetUiFont()
  document.documentElement.removeAttribute('style')
})

const text = (el: Element | null): string => el?.textContent.replace(/\s+/g, ' ').trim() ?? ''

describe('ISC-1211: what the preview says', () => {
  it('has an H1, two paragraphs, an H2, a list and a TypeScript block, and no blockquote', () => {
    const host = mountSpecimen(FONT_PRESETS.editorial)
    const page = host.querySelector('[data-font-preset-specimen]')
    expect(page).not.toBeNull()
    expect(page?.querySelectorAll('[data-sample="h1"]')).toHaveLength(1)
    expect(page?.querySelectorAll('[data-sample="h2"]')).toHaveLength(1)
    expect(page?.querySelectorAll('p')).toHaveLength(2)
    expect(page?.querySelectorAll('ul > li').length).toBeGreaterThanOrEqual(3)
    expect(page?.querySelectorAll('blockquote')).toHaveLength(0)
    // Bold, italic, a link and inline code, in the first paragraph.
    const first = page?.querySelector('p')
    expect(first?.querySelector('strong')).not.toBeNull()
    expect(first?.querySelector('em')).not.toBeNull()
    expect(first?.querySelector('a')).not.toBeNull()
    expect(first?.querySelector('code')).not.toBeNull()
    // Order: H1, paragraphs, H2, list, then the code.
    const order = [...(page?.children ?? [])].map((el) => el.tagName)
    expect(order).toEqual(['DIV', 'P', 'P', 'DIV', 'UL', 'PRE'])
    expect(page?.children[0]?.getAttribute('data-sample')).toBe('h1')
    expect(page?.children[3]?.getAttribute('data-sample')).toBe('h2')
    // The settings page has its own headings: the sample's are not headings of it.
    expect(page?.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0)
  })

  it('is readable English, not filler', () => {
    const host = mountSpecimen(FONT_PRESETS.modern)
    const prose = [...host.querySelectorAll('[data-sample], p, li')].map(text).join(' ')
    expect(prose).not.toMatch(/lorem|ipsum|dolor/i)
    const words = prose.split(' ').filter((word) => /^[A-Za-z]{3,}$/.test(word))
    expect(words.length).toBeGreaterThan(40)
    for (const common of ['the', 'and', 'was', 'one']) expect(words).toContain(common)
  })

  it('has a TypeScript block of at least 15 lines with no line too long to fit a narrow column', () => {
    const host = mountSpecimen(FONT_PRESETS.journal)
    const lines = text0(host.querySelector('[data-font-preset-code-block]')).split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(15)
    expect(lines.join('\n')).toContain('interface Shelf {')
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(40)
  })
})

/** The text exactly as written, with line breaks kept (`text()` folds them). */
const text0 = (el: Element | null): string => el?.textContent ?? ''

describe('ISC-1212: the code takes the theme colors', () => {
  const themeFiles = readdirSync(resolve(root, 'src/styles/themes')).filter((f) =>
    f.endsWith('.css'),
  )

  it('is cut into stretches that name theme tokens, and the text is the sample unchanged', async () => {
    const host = mountSpecimen(FONT_PRESETS.system)
    const block = host.querySelector('[data-font-preset-code-block]')
    const plain = text0(block)
    await vi.waitFor(() => {
      expect(block?.querySelectorAll('[data-token]').length).toBeGreaterThan(10)
    })
    // Coloring adds spans and takes no character away.
    expect(text0(block)).toBe(plain)
    const tokens = new Set(
      [...(block?.querySelectorAll<HTMLElement>('[data-token]') ?? [])].map(
        (el) => el.dataset.token ?? '',
      ),
    )
    for (const expected of [
      'syntax-keyword',
      'syntax-string',
      'syntax-number',
      'syntax-comment',
      'syntax-function',
      'syntax-type',
    ]) {
      expect(tokens).toContain(expected)
    }
    // Every stretch is painted with the token's variable, not a color of its own.
    for (const el of block?.querySelectorAll<HTMLElement>('[data-token]') ?? []) {
      expect(el.style.color).toBe(`var(--${el.dataset.token ?? ''})`)
    }
    // And every theme defines every token the code uses, so no theme leaves a stretch uncolored.
    expect(themeFiles.length).toBeGreaterThanOrEqual(5)
    for (const file of themeFiles) {
      const css = readFileSync(join(root, 'src/styles/themes', file), 'utf8')
      for (const token of tokens) {
        expect(css, `${file} defines --${token}`).toMatch(new RegExp(`--${token}\\s*:`))
      }
    }
  })

  it('changes color with the theme and not by being drawn again', async () => {
    const host = mountSpecimen(FONT_PRESETS.system)
    const block = host.querySelector('[data-font-preset-code-block]')
    await vi.waitFor(() => {
      expect(block?.querySelector('[data-token="syntax-keyword"]')).not.toBeNull()
    })
    const keyword = block?.querySelector<HTMLElement>('[data-token="syntax-keyword"]')
    const html = block?.innerHTML
    document.documentElement.style.setProperty('--syntax-keyword', '#ff0000')
    document.documentElement.style.setProperty('--syntax-keyword', '#0000ff')
    // The same node, the same markup: the variable moved and nothing in the page had to be redone.
    expect(block?.querySelector('[data-token="syntax-keyword"]')).toBe(keyword)
    expect(block?.innerHTML).toBe(html)
    expect(keyword?.style.color).toBe('var(--syntax-keyword)')
  })
})

describe('ISC-1213: the preset sets the page, the UI settings do not', () => {
  const metrics = (host: HTMLElement): Record<string, string> => {
    const px = (selector: string, key: 'fontSize' | 'lineHeight' | 'fontFamily'): string =>
      host.querySelector<HTMLElement>(selector)?.style[key] ?? ''
    return {
      pageSize: px('[data-font-preset-specimen]', 'fontSize'),
      pageLine: px('[data-font-preset-specimen]', 'lineHeight'),
      h1: px('[data-sample="h1"]', 'fontSize'),
      h2: px('[data-sample="h2"]', 'fontSize'),
      headingFamily: px('[data-sample="h1"]', 'fontFamily'),
      bodyFamily: px('[data-font-preset-specimen]', 'fontFamily'),
      codeSize: px('[data-font-preset-code-block]', 'fontSize'),
      codeLine: px('[data-font-preset-code-block]', 'lineHeight'),
      codeFamily: px('[data-font-preset-code-block]', 'fontFamily'),
      inlineScale: px('[data-font-preset-inline-code]', 'fontSize'),
    }
  }

  it('sets every built-in preset in its own fonts, sizes, line heights and heading scale', () => {
    for (const id of FONT_PRESET_IDS) {
      const preset = FONT_PRESETS[id]
      const m = metrics(mountSpecimen(preset))
      const round = (value: number): string => `${String(Math.round(value * 100) / 100)}px`
      expect(m.pageSize).toBe(`${String(preset.size)}px`)
      expect(m.pageLine).toBe(String(preset.lineHeight))
      expect(m.h1).toBe(round(preset.size * (preset.headingScale[0] ?? 1)))
      expect(m.h2).toBe(round(preset.size * (preset.headingScale[1] ?? 1)))
      expect(m.headingFamily).toContain(
        preset.heading.stack.split(',')[0]?.replace(/["']/g, '') ?? '',
      )
      expect(m.bodyFamily).toContain(preset.body.stack.split(',')[0]?.replace(/["']/g, '') ?? '')
      expect(m.codeSize).toBe(`${String(preset.codeSize)}px`)
      expect(m.codeLine).toBe(String(preset.codeLineHeight))
      expect(m.codeFamily).toContain(preset.code.stack.split(',')[0]?.replace(/["']/g, '') ?? '')
      expect(m.inlineScale).toBe(`${String(preset.inlineCodeScale)}em`)
    }
  })

  it('follows a preset with metrics of its own, not a fixed table', () => {
    const odd: FontPreset = {
      ...FONT_PRESETS.editorial,
      size: 20,
      lineHeight: 1.9,
      codeSize: 11,
      codeLineHeight: 1.2,
      headingScale: [3, 2, 1, 1, 1, 1],
    }
    const m = metrics(mountSpecimen(odd))
    expect(m).toMatchObject({
      pageSize: '20px',
      pageLine: '1.9',
      h1: '60px',
      h2: '40px',
      codeSize: '11px',
      codeLine: '1.2',
    })
  })

  it('does not change when the interface font or size does', () => {
    const preset = FONT_PRESETS.journal
    const host = mountSpecimen(preset)
    const before = host.innerHTML
    const metricsBefore = metrics(host)
    for (const size of [11, 16]) {
      settings.ui.fontSize = size
      settings.ui.fontFamily = 'Georgia'
      updateUiFont()
      expect(document.documentElement.style.getPropertyValue('--ui-font-size')).toBe(
        `${String(size)}px`,
      )
      expect(metrics(host)).toEqual(metricsBefore)
      expect(host.innerHTML).toBe(before)
    }
    expect(before).not.toMatch(
      /--ui-font-size|--font-sans|text-(xs|sm|base|lg|chrome|micro|compact)\b/,
    )
  })
})
