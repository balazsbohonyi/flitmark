// @vitest-environment jsdom
/**
 * The preview of a font preset (P9.3-T6 and T12, ISC-1211 to ISC-1213, ISC-1249): a small card with a
 * heading, a paragraph with inline code, a second one with a link, and a short TypeScript function, set
 * in the preset's own fonts, sizes, line heights and heading scale, with its code colored by the
 * theme's syntax tokens, and an empty line after the heading and each paragraph (T19). How it looks in
 * the real window is the owner's (ISC-1214); the real-browser colors in two themes are in the ISA Verification.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { documentFontVariables, FONT_VARIABLES } from '@/editor/documentFonts'
import PresetSpecimen from '@/features/settings/PresetSpecimen.vue'
import { resetUiFont, updateUiFont } from '@/features/settings/uiFont'
import {
  applyDensity,
  compactLineHeight,
  compactSize,
  FONT_PRESET_IDS,
  FONT_PRESETS,
  resolveFontMetrics,
  type FontDensity,
  type FontPreset,
  type FontSettingsInput,
} from '@/lib/fontPresets'
import { resetSettings, settings } from '@/lib/settings'

const root = resolve(import.meta.dirname, '../..')
const mounted: { app: App; host: HTMLElement }[] = []

function mountSpecimen(
  preset: FontPreset,
  density: FontDensity = 'comfort',
  fonts?: Readonly<FontSettingsInput>,
): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () =>
      h(PresetSpecimen, fonts === undefined ? { preset, density } : { preset, density, fonts }),
  })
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

describe('ISC-1211 and ISC-1249: what the card says', () => {
  it('has one heading, three paragraphs (the first with inline code), a link, a TypeScript block and a list, and nothing else (ISC-1288)', () => {
    const host = mountSpecimen(FONT_PRESETS.editorial)
    const page = host.querySelector('[data-font-preset-specimen]')
    expect(page).not.toBeNull()
    expect(page?.querySelectorAll('[data-sample]')).toHaveLength(1)
    expect(page?.querySelectorAll('[data-sample="h3"]')).toHaveLength(1)
    expect(page?.querySelectorAll('p')).toHaveLength(3)
    expect(page?.querySelector('p code')).not.toBeNull()
    expect(page?.querySelectorAll('pre')).toHaveLength(1)
    expect(page?.querySelectorAll('ul')).toHaveLength(1)
    expect(page?.querySelectorAll('li')).toHaveLength(6)
    expect(page?.querySelectorAll('ol, blockquote, a, img, table')).toHaveLength(0)
    // The heading, two paragraphs, the code, a third paragraph, then the list: the tail is what the
    // bottom edge cuts, so the code is always above it.
    const order = [...(page?.children ?? [])].map((el) => el.tagName)
    expect(order).toEqual(['DIV', 'P', 'P', 'PRE', 'P', 'UL'])
    // The settings page has its own headings: the sample's are not headings of it.
    expect(page?.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0)
  })

  it('is readable English, not filler, and holds no font names or sizes', () => {
    const host = mountSpecimen(FONT_PRESETS.modern)
    const prose = [...host.querySelectorAll('[data-sample], p')].map(text).join(' ')
    expect(prose).not.toMatch(/lorem|ipsum|dolor/i)
    const words = prose.split(' ').filter((word) => /^[A-Za-z]{3,}$/.test(word))
    expect(words.length).toBeGreaterThan(10)
    for (const common of ['the', 'and', 'that']) expect(words).toContain(common)
    // What the preset's fonts and size are is said in the list rows, not in the card.
    const all = text(host)
    for (const name of [FONT_PRESETS.modern.heading.name, FONT_PRESETS.modern.body.name]) {
      expect(all).not.toContain(name)
    }
    expect(all).not.toMatch(/\d+px/)
  })

  it('has a paragraph of at least three sentences with the inline code in it (ISC-1259)', () => {
    for (const id of FONT_PRESET_IDS) {
      const host = mountSpecimen(FONT_PRESETS[id])
      const paragraph = host.querySelector('[data-font-preset-body]')
      expect(paragraph?.querySelector('[data-font-preset-inline-code]'), id).not.toBeNull()
      const sentences = text(paragraph)
        .split(/(?<=[.!?])\s+/)
        .filter((s) => s !== '')
      expect(sentences.length, id).toBeGreaterThanOrEqual(3)
    }
  })

  it('has a TypeScript function of three to eight lines, none too long for a narrow card', () => {
    const host = mountSpecimen(FONT_PRESETS.journal)
    const lines = text0(host.querySelector('[data-font-preset-code-block]')).split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(3)
    expect(lines.length).toBeLessThanOrEqual(8)
    // Four lines: with the empty lines and the second paragraph a fifth pushes Editorial and Journal off the card.
    expect(lines.length).toBeLessThanOrEqual(4)
    expect(lines.join('\n')).toContain('async function load(')
    expect(Math.max(...lines.map((line) => line.length))).toBeLessThanOrEqual(40)
  })

  it('scrolls inside itself (ISC-1290): what does not fit is reached by scrolling, and the card keeps its height', () => {
    const host = mountSpecimen({ ...FONT_PRESETS.editorial, size: 40, codeSize: 30 })
    const page = host.querySelector<HTMLElement>('[data-font-preset-specimen]')
    expect(page?.className).toContain('overflow-y-auto')
    expect(page?.className).toContain('min-h-0')
    expect(page?.className).toContain('flex-1')
    expect(page?.className).not.toContain('overflow-hidden')
    // At its end the wheel goes on to the Settings panel, as it does from the preset list.
    expect(page?.className).not.toContain('overscroll-')
    // Nothing inside scrolls on its own: there is one scroll container, the card.
    for (const el of page?.querySelectorAll<HTMLElement>('*') ?? []) {
      expect(el.className, el.tagName).not.toMatch(/overflow-(?:auto|scroll|y-auto|y-scroll)/)
    }
  })

  it('shows its scrollbar only while it scrolls (ISC-1290): data-scrolling is set by a scroll and cleared when idle', async () => {
    const host = mountSpecimen(FONT_PRESETS.editorial)
    const page = host.querySelector<HTMLElement>('[data-font-preset-specimen]')
    if (page === null) throw new Error('no card')
    expect(page.dataset.scrolling).toBeUndefined()
    page.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(page.dataset.scrolling).toBe('true')
    await new Promise((resolve) => setTimeout(resolve, 900))
    await nextTick()
    expect(page.dataset.scrolling).toBeUndefined()
  })
})

/** The text exactly as written, with line breaks kept (`text()` folds them). */
const text0 = (el: Element | null): string => el?.textContent ?? ''

describe('ISC-1273 and ISC-1274: the empty lines, the second paragraph and the link', () => {
  const gapOf = (el: Element | null | undefined): string =>
    (el as HTMLElement | null)?.style.marginTop ?? ''

  it('leaves one empty body line after the heading and after each paragraph, in every preset and both densities', () => {
    for (const id of FONT_PRESET_IDS) {
      for (const density of ['comfort', 'compact'] as const) {
        const preset = FONT_PRESETS[id]
        const host = mountSpecimen(preset, density)
        const metrics = applyDensity(preset, density)
        const line = Math.round(metrics.size * metrics.lineHeight * 100) / 100
        const page = host.querySelector('[data-font-preset-specimen]')
        const label = id + ' ' + density
        expect(line, label).toBeGreaterThan(10)
        // The first paragraph sits one line under the heading, the second one under the first, the code under the second.
        expect(gapOf(page?.querySelector('[data-font-preset-body]')), label).toBe(
          `${String(line)}px`,
        )
        expect(gapOf(page?.querySelector('[data-font-preset-second]')), label).toBe(
          `${String(line)}px`,
        )
        expect(gapOf(page?.querySelector('[data-font-preset-code-block]')), label).toBe(
          `${String(line)}px`,
        )
        // The third paragraph and the list follow the code and the paragraph the same way (ISC-1288).
        expect(gapOf(page?.querySelector('[data-font-preset-third]')), label).toBe(
          `${String(line)}px`,
        )
        expect(gapOf(page?.querySelector('[data-font-preset-list]')), label).toBe(
          `${String(line)}px`,
        )
        // The heading itself has no margin of its own, and no paragraph carries a class margin besides.
        expect(gapOf(page?.querySelector('[data-font-preset-heading]')), label).toBe('')
        for (const p of page?.querySelectorAll('p') ?? [])
          expect(p.className, label).not.toMatch(/\bm[tby]?-/)
      }
    }
  })

  it('follows the density: Compact leaves a smaller empty line than Comfort', () => {
    const comfort = mountSpecimen(FONT_PRESETS.system, 'comfort')
    const compact = mountSpecimen(FONT_PRESETS.system, 'compact')
    const of = (host: HTMLElement): number =>
      Number.parseFloat(gapOf(host.querySelector('[data-font-preset-body]')))
    expect(of(compact)).toBeLessThan(of(comfort))
  })

  it('has a second paragraph with a link-looking span in it, and no real link', () => {
    const host = mountSpecimen(FONT_PRESETS.modern)
    const second = host.querySelector('[data-font-preset-second]')
    const link = second?.querySelector('[data-font-preset-link]')
    expect(second?.tagName).toBe('P')
    expect(link).not.toBeNull()
    expect(text(link ?? null).length).toBeGreaterThan(3)
    expect(link?.className).toContain('text-syntax-link')
    expect(link?.className).toContain('underline')
    // The preview must not navigate anywhere: the link is drawn, not made.
    expect(host.querySelectorAll('a, [href]')).toHaveLength(0)
    expect(link?.parentElement).toBe(second)
  })
})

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
      h3: px('[data-sample="h3"]', 'fontSize'),
      headingFamily: px('[data-sample="h3"]', 'fontFamily'),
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
      expect(m.h3).toBe(round(preset.size * (preset.headingScale[2] ?? 1)))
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

  it("sets the Compact sizes and line heights with Compact on, and the preset's own with Comfort (ISC-1260)", () => {
    for (const id of FONT_PRESET_IDS) {
      const preset = FONT_PRESETS[id]
      const compact = applyDensity(preset, 'compact')
      expect(compact.size, id).toBeLessThan(preset.size)
      const round = (value: number): string => `${String(Math.round(value * 100) / 100)}px`
      const m = metrics(mountSpecimen(preset, 'compact'))
      expect(m.pageSize, id).toBe(`${String(compact.size)}px`)
      expect(m.pageLine, id).toBe(String(compact.lineHeight))
      expect(m.h3, id).toBe(round(compact.size * (preset.headingScale[2] ?? 1)))
      expect(m.codeSize, id).toBe(`${String(compact.codeSize)}px`)
      expect(m.codeLine, id).toBe(String(compact.codeLineHeight))
      const comfort = metrics(mountSpecimen(preset, 'comfort'))
      expect(comfort.pageSize, id).toBe(`${String(preset.size)}px`)
      expect(comfort.codeSize, id).toBe(`${String(preset.codeSize)}px`)
    }
  })

  it('follows a preset with metrics of its own, not a fixed table', () => {
    const odd: FontPreset = {
      ...FONT_PRESETS.editorial,
      size: 20,
      lineHeight: 1.9,
      codeSize: 11,
      codeLineHeight: 1.2,
      headingScale: [3, 2, 1.5, 1, 1, 1],
    }
    const m = metrics(mountSpecimen(odd))
    expect(m).toMatchObject({
      pageSize: '20px',
      pageLine: '1.9',
      h3: '30px',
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

describe('ISC-1288: developer text that fills the card down to its bottom edge', () => {
  it('writes about code and a build, not about oil', () => {
    const host = mountSpecimen(FONT_PRESETS.editorial)
    const all = text(host)
    for (const word of ['test', 'commit', 'log']) expect(all).toContain(word)
    expect(all).not.toMatch(/coat|oil|workshop|wood/i)
  })

  it('has more text than the card of a maximized full HD window holds, which scrolls and has no fade over its end', () => {
    const host = mountSpecimen(FONT_PRESETS.editorial)
    const page = host.querySelector<HTMLElement>('[data-font-preset-specimen]')
    // The card scrolls (ISC-1290), so nothing is cut off and nothing needs a fade over the last lines.
    expect(page?.className).toContain('overflow-y-auto')
    expect(page?.className).not.toContain('after:')
    expect(page?.className).not.toContain('overflow-hidden')
    // A list of six after the code, and a third paragraph before it: the tail below the fold.
    expect(host.querySelectorAll('[data-font-preset-list] li')).toHaveLength(6)
    const third = host.querySelector('[data-font-preset-third]')
    expect(
      third?.compareDocumentPosition(host.querySelector('[data-font-preset-code-block]') as Node),
    ).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  })
})

describe('ISC-1440: Preset Preview applies font overrides first and density after, live', () => {
  const readMetrics = (host: HTMLElement): Record<string, string> => {
    const read = (
      selector: string,
      key: 'fontSize' | 'lineHeight' | 'fontFamily' | 'marginTop',
    ): string => host.querySelector<HTMLElement>(selector)?.style[key] ?? ''
    return {
      pageSize: read('[data-font-preset-specimen]', 'fontSize'),
      pageLine: read('[data-font-preset-specimen]', 'lineHeight'),
      bodyFamily: read('[data-font-preset-specimen]', 'fontFamily'),
      h3Size: read('[data-sample="h3"]', 'fontSize'),
      headingFamily: read('[data-sample="h3"]', 'fontFamily'),
      bodyGap: read('[data-font-preset-body]', 'marginTop'),
      inlineScale: read('[data-font-preset-inline-code]', 'fontSize'),
      inlineCodeFamily: read('[data-font-preset-inline-code]', 'fontFamily'),
      codeSize: read('[data-font-preset-code-block]', 'fontSize'),
      codeLine: read('[data-font-preset-code-block]', 'lineHeight'),
      codeFamily: read('[data-font-preset-code-block]', 'fontFamily'),
    }
  }

  const roundPx = (value: number): string => `${String(Math.round(value * 100) / 100)}px`

  it('applies size, codeSize, lineHeight, codeLineHeight, headingScale and family overrides live to match documentFontVariables', async () => {
    const preset = FONT_PRESETS.editorial
    settings.fonts.preset = preset.id
    const host = mountSpecimen(preset, 'comfort', settings.fonts)

    settings.fonts.size = 20
    settings.fonts.codeSize = 16
    settings.fonts.lineHeight = 1.8
    settings.fonts.codeLineHeight = 1.7
    settings.fonts.headingScale = [2.2, 1.8, 1.5, 1.2, 1.1, 1]
    settings.fonts.body = 'Courier New'
    settings.fonts.heading = 'Georgia'
    settings.fonts.code = 'Fira Code'
    await nextTick()

    const vars = documentFontVariables(settings.fonts, settings.editor, preset)
    const { effective } = resolveFontMetrics(settings.fonts, preset)
    const m = readMetrics(host)

    expect(m.pageSize).toBe(vars[FONT_VARIABLES.size])
    expect(m.pageLine).toBe(vars[FONT_VARIABLES.lineHeight])
    expect(m.h3Size).toBe(roundPx(effective.size * Number(vars[FONT_VARIABLES.headingScale(3)])))
    expect(m.bodyGap).toBe(roundPx(effective.size * effective.lineHeight))
    expect(m.codeSize).toBe(`${String(effective.codeSize)}px`)
    expect(m.codeLine).toBe(vars[FONT_VARIABLES.codeLineHeight])
    expect(m.inlineScale).toBe(`${vars[FONT_VARIABLES.inlineCodeScale] ?? ''}em`)
    expect(m.bodyFamily).toContain('Courier New')
    expect(m.bodyFamily).toContain('Lora Variable')
    expect(m.headingFamily).toContain('Georgia')
    expect(m.headingFamily).toContain('Montserrat Variable')
    expect(m.codeFamily).toContain('Fira Code Variable')
    expect(m.codeFamily).toContain('JetBrains Mono Variable')
    expect(m.inlineCodeFamily).toContain('Fira Code Variable')
  })

  it('applies overrides first and Comfort/Compact density after, updating live on density toggle', async () => {
    const preset = FONT_PRESETS.editorial
    settings.fonts.preset = preset.id
    settings.fonts.size = 20
    settings.fonts.codeSize = 16
    settings.fonts.lineHeight = 1.8
    settings.fonts.codeLineHeight = 1.7
    settings.fonts.density = 'comfort'

    const host = mountSpecimen(preset, 'comfort', settings.fonts)
    const comfort = readMetrics(host)
    expect(comfort.pageSize).toBe('20px')
    expect(comfort.codeSize).toBe('16px')
    expect(comfort.pageLine).toBe('1.8')
    expect(comfort.codeLine).toBe('1.7')

    settings.fonts.density = 'compact'
    await nextTick()

    const { effective } = resolveFontMetrics(settings.fonts, preset)
    const compact = readMetrics(host)
    expect(effective.size).toBe(compactSize(20))
    expect(effective.codeSize).toBe(compactSize(16))
    expect(effective.lineHeight).toBe(compactLineHeight(1.8))
    expect(effective.codeLineHeight).toBe(compactLineHeight(1.7))

    expect(compact.pageSize).toBe(`${String(effective.size)}px`)
    expect(compact.codeSize).toBe(`${String(effective.codeSize)}px`)
    expect(compact.pageLine).toBe(String(effective.lineHeight))
    expect(compact.codeLine).toBe(String(effective.codeLineHeight))
    expect(compact.h3Size).toBe(roundPx(effective.size * (effective.headingScale[2] ?? 1)))
    expect(compact.bodyGap).toBe(roundPx(effective.size * effective.lineHeight))
  })

  it('returns to the preset metrics with active density when overrides are reset', async () => {
    const preset = FONT_PRESETS.modern
    settings.fonts.preset = preset.id
    settings.fonts.density = 'compact'
    settings.fonts.size = 22
    settings.fonts.codeSize = 17
    settings.fonts.lineHeight = 1.9
    settings.fonts.codeLineHeight = 1.75
    settings.fonts.headingScale = [2.4, 2, 1.6, 1.3, 1.1, 1]
    settings.fonts.body = 'Georgia'
    settings.fonts.heading = 'Verdana'
    settings.fonts.code = 'Consolas'

    const host = mountSpecimen(preset, 'compact', settings.fonts)
    expect(readMetrics(host).pageSize).toBe(`${String(compactSize(22))}px`)

    settings.fonts.size = null
    settings.fonts.codeSize = null
    settings.fonts.lineHeight = null
    settings.fonts.codeLineHeight = null
    settings.fonts.headingScale = null
    settings.fonts.body = ''
    settings.fonts.heading = ''
    settings.fonts.code = ''
    await nextTick()

    const expected = applyDensity(preset, 'compact')
    const after = readMetrics(host)
    expect(after.pageSize).toBe(`${String(expected.size)}px`)
    expect(after.codeSize).toBe(`${String(expected.codeSize)}px`)
    expect(after.pageLine).toBe(String(expected.lineHeight))
    expect(after.codeLine).toBe(String(expected.codeLineHeight))
    expect(after.h3Size).toBe(roundPx(expected.size * (preset.headingScale[2] ?? 1)))
    expect(after.inlineScale).toBe(`${String(preset.inlineCodeScale)}em`)
    expect(after.bodyFamily).not.toContain('Georgia')
    expect(after.headingFamily).not.toContain('Verdana')
    expect(after.codeFamily).not.toContain('Consolas')
  })
})
