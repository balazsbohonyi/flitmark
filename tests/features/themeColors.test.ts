// @vitest-environment jsdom
/**
 * The color editor, as the theme Sheet shows it (ISC-454 to ISC-456): every token of the theme in
 * force, in groups; a text field that checks what is typed; a picker popover for every color, with
 * alpha; a warning when a required pair falls under its floor. It draws nothing for a built-in theme
 * (the Sheet is only for a theme of the user's). The Sheet around it is tested in themeSheet.test.ts.
 */
import { ensureSyntaxTree } from '@codemirror/language'
import { Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type App } from 'vue'
import { Document } from '@/documents/document'
import { createFollowerState, createView } from '@/editor/create'
import { minimap } from '@/editor/minimap'
import { previewEffect } from '@/editor/previewMode'
import { baseColorOf, copyTheme, flushThemeColors } from '@/features/themes/customize'
import { loadSettings, resetSettingsState } from '@/features/settings/store'
import {
  loadThemes,
  resetThemesState,
  settledThemes,
  watchThemesFolder,
} from '@/features/themes/store'
import ThemeColors from '@/features/themes/ThemeColors.vue'
import {
  contrast,
  formatColor,
  toHexColor,
  fromHsv,
  parseColor,
  toHexString,
  toHsv,
  tryParseColor,
} from '@/lib/color'
import { uniformEndings } from '@/lib/endings'
import { COLOR_FORMATS, resetSettings, settings } from '@/lib/settings'
import { OPTIONAL_TOKENS, THEME_GROUPS, THEME_TOKENS, tokensOf } from '@/lib/themeTokens'
import { THEME_TOKEN_USAGE, usageOf } from '@/lib/themeTokenUsage'
import { setHost, type OpenedFile } from '@/platform'
import {
  createMockHost,
  MOCK_SETTINGS_FILE,
  MOCK_THEMES_FOLDER,
  type MockHost,
} from '@/platform/mock'
import { PaneEditor } from '@/workbench/paneEditor'
import { parseJsonc } from '../helpers/jsonc'
import { tooltipApp } from '../helpers/tooltips'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const themeFile = (name: string): string => `${MOCK_THEMES_FOLDER}/${name}.json`

async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let mounted: { app: App; host: HTMLElement } | undefined
const stops: (() => void)[] = []

async function mount(files: Record<string, string> = {}): Promise<void> {
  host = createMockHost({ files })
  setHost(host)
  await loadSettings()
  await loadThemes()
  stops.push(await watchThemesFolder())
  const element = document.createElement('div')
  document.body.append(element)
  const app = tooltipApp(ThemeColors)
  app.mount(element)
  mounted = { app, host: element }
  await flush()
}

beforeEach(() => {
  resetSettings()
  resetSettingsState()
  resetThemesState()
  document.documentElement.className = 'dark'
  document.documentElement.removeAttribute('style')
})

afterEach(() => {
  while (stops.length > 0) stops.pop()?.()
  mounted?.app.unmount()
  mounted?.host.remove()
  mounted = undefined
  setHost(undefined)
})

const rowOf = (token: string): HTMLElement => {
  const row = document.querySelector<HTMLElement>(`[data-theme-token="${token}"]`)
  if (row === null) throw new Error(`no row for ${token}`)
  return row
}
const fieldOf = (token: string): HTMLInputElement => {
  const field = rowOf(token).querySelector<HTMLInputElement>('[data-theme-text]')
  if (field === null) throw new Error(`no field for ${token}`)
  return field
}

async function type(token: string, text: string, how: 'change' | 'enter' = 'enter'): Promise<void> {
  const field = fieldOf(token)
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  if (how === 'enter')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  else field.dispatchEvent(new Event('change', { bubbles: true }))
  await flush()
}

/** The color fields of the tokens every theme has. */
const setFields = (): HTMLInputElement[] =>
  [...document.querySelectorAll<HTMLElement>('[data-theme-token]')]
    .filter((row) => !OPTIONAL_TOKENS.has(row.dataset.themeToken ?? ''))
    .map((row) => row.querySelector<HTMLInputElement>('[data-theme-text]'))
    .filter((field) => field !== null)

const fileColors = (name: string): Record<string, string> =>
  (parseJsonc(host.files.read(themeFile(name)) ?? '{}') as { colors?: Record<string, string> })
    .colors ?? {}

const MINE = '{ "base": "dark", "colors": { "background": "#101418" } }'
const SELECT_MINE = { [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }', [themeFile('mine')]: MINE }

/** The same, with the settings of the color editor spelled out. */
const withThemes = (themes: Record<string, unknown>): Record<string, string> => ({
  [MOCK_SETTINGS_FILE]: JSON.stringify({ theme: 'mine', themes }),
  [themeFile('mine')]: MINE,
})
/** Contrast lines are hidden by default (ISC-465), so the tests of the lines ask for them. */
const SHOW_WARNINGS = (file?: string): Record<string, string> => ({
  ...withThemes({ hideContrastWarnings: false }),
  ...(file === undefined ? {} : { [themeFile('mine')]: file }),
})

describe('a built-in theme', () => {
  it('has no editor: it draws nothing, and no copy is offered here', async () => {
    await mount()
    expect(document.querySelector('[data-theme-colors]')).toBeNull()
    expect(document.querySelectorAll('[data-theme-token]')).toHaveLength(0)
    expect(document.querySelector('[data-theme-customize]')).toBeNull()
  })

  it('shows the editor once a copy of it is the theme in force', async () => {
    await mount()
    expect((await copyTheme(undefined, 'Dark copy')).ok).toBe(true)
    await settledThemes()
    await flush()
    expect(settings.theme).toBe('Dark copy')
    expect(document.querySelectorAll('[data-theme-token]')).toHaveLength(THEME_TOKENS.length)
  })
})

describe('a user theme: every token, in groups', () => {
  it('lists all tokens under Core, Sidebar, Chrome, Editor, Syntax and Markdown source, each with a swatch and a field', async () => {
    await mount(SELECT_MINE)
    const groups = [...document.querySelectorAll('[data-theme-group]')].map((group) =>
      group.getAttribute('data-theme-group'),
    )
    expect(groups).toEqual(THEME_GROUPS.map((group) => group.id))
    for (const group of THEME_GROUPS) {
      const rows = [
        ...document.querySelectorAll(`[data-theme-group="${group.id}"] [data-theme-token]`),
      ]
      expect(rows.map((row) => row.getAttribute('data-theme-token'))).toEqual(
        tokensOf(group.id).map((token) => token.name),
      )
    }
    expect(document.querySelectorAll('[data-theme-swatch]')).toHaveLength(THEME_TOKENS.length)
    expect(document.querySelectorAll('[data-theme-text]')).toHaveLength(THEME_TOKENS.length)
  })

  it('shows the file’s color for a token it holds and the base’s for one it leaves out', async () => {
    await mount(SELECT_MINE)
    expect(fieldOf('background').value).toBe('#101418')
    expect(fieldOf('foreground').value).not.toBe('')
    expect(document.querySelector('[data-theme-base]')).toBeNull()
  })
})

describe('ISC-455, ISC-1275 and ISC-1276: typing a color', () => {
  // Any of the four formats can be typed in any mode; what is written is always hex (ISC-1275, ISC-1276).
  const TYPED = [
    ['#ff8800', '#ff8800'],
    ['#FF8800', '#ff8800'],
    ['#ff880080', '#ff880080'],
    ['rgb(255, 136, 0)', '#ff8800'],
    ['rgb(255 136 0)', '#ff8800'],
    ['rgba(255, 136, 0, 0.5)', '#ff880080'],
    ['hsl(30, 100%, 50%)', '#ff8000'],
    ['hsl(30deg 100% 50% / 50%)', '#ff800080'],
    ['hsla(30 100% 50% / 0.5)', '#ff800080'],
    ['oklch(0.7 0.1 200)', toHexColor('oklch(0.7 0.1 200)')],
    ['oklch(0.7 0.1 200 / 0.5)', toHexColor('oklch(0.7 0.1 200 / 0.5)')],
  ] as const
  const CASES = COLOR_FORMATS.flatMap((mode) =>
    TYPED.map(([typed, written]) => [typed, mode, written] as const),
  )

  it.each(CASES)(
    'writes and applies %s on Enter in %s mode as the hex %s',
    async (typed, mode, written) => {
      await mount(withThemes({ colorFormat: mode }))
      await type('primary', typed)
      await settledThemes()
      expect(written).toMatch(/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/)
      expect(fileColors('mine').primary).toBe(written)
      expect(document.documentElement.style.getPropertyValue('--primary')).toBe(written)
      expect(rowOf('primary').querySelector('[data-theme-error]')).toBeNull()
      // The field shows it in the chosen format afterwards, the file stays hex.
      expect(fieldOf('primary').value).toBe(formatColor(written, mode))
    },
  )

  it.each(['rgb', 'hsl', 'oklch'] as const)(
    'writes nothing when the typed color is the one the file holds, spelled in %s',
    async (spelled) => {
      await mount(SELECT_MINE)
      const before = host.files.read(themeFile('mine'))
      expect(fileColors('mine').background).toBe('#101418')
      await type('background', formatColor('#101418', spelled))
      await settledThemes()
      expect(host.files.read(themeFile('mine'))).toBe(before)
    },
  )

  it('names what an rgb or hsl color is for a shape error, not a number out of range', async () => {
    await mount(SELECT_MINE)
    await type('primary', 'rgb(1, 2, 3, 4, 5)')
    await settledThemes()
    const shown = rowOf('primary').querySelector('[data-theme-error]')?.textContent ?? ''
    expect(shown).toContain('plain numbers in range')
    expect(shown).not.toContain('out of range:')
  })

  it('writes on leaving the field, too', async () => {
    await mount(SELECT_MINE)
    await type('primary', '#ff8800', 'change')
    await settledThemes()
    expect(fileColors('mine').primary).toBe('#ff8800')
  })

  it.each([
    ['red', 'a named color'],
    ['#12', 'a short hex'],
    ['', 'nothing'],
    ['url(x)', 'a url'],
    ['rgb(256, 0, 0)', 'a channel above 255'],
    ['rgb(var(--x), 1, 2)', 'a variable inside rgb'],
    ['rgb(1, 2, 3, 4, 5)', 'a fifth argument'],
    ['hsl(10, 20, 30)', 'saturation and lightness without percent signs'],
    ['hsl(361, 50%, 50%)', 'a hue above 360'],
    ['hsl(10 20% 30% / 2)', 'an alpha above 1'],
  ])('refuses %j (%s), shows why, and writes nothing', async (value) => {
    await mount(SELECT_MINE)
    await type('primary', value)
    await settledThemes()
    expect(host.files.read(themeFile('mine'))).toBe(MINE)
    expect(
      rowOf('primary').querySelector('[data-theme-error]')?.textContent?.length,
    ).toBeGreaterThan(5)
    expect(fieldOf('primary').getAttribute('aria-invalid')).toBe('true')
    expect(document.documentElement.style.getPropertyValue('--primary')).toBe('')
  })

  it('drops a refused value on Escape and shows the file’s color again', async () => {
    await mount(SELECT_MINE)
    const before = fieldOf('primary').value
    await type('primary', 'red')
    fieldOf('primary').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(rowOf('primary').querySelector('[data-theme-error]')).toBeNull()
    expect(fieldOf('primary').value).toBe(before)
  })

  it('writes nothing when the value typed is the one already there', async () => {
    await mount(SELECT_MINE)
    await type('background', '#101418')
    await settledThemes()
    expect(host.files.read(themeFile('mine'))).toBe(MINE)
  })
})

describe('ISC-467: every color in the chosen format', () => {
  const MIXED = JSON.stringify({
    base: 'dark',
    colors: {
      background: '#101418',
      foreground: 'oklch(0.9 0.01 262)',
      primary: '#FFF',
      border: '#ffffff80',
      accent: 'oklch(0.7 0.1 200 / 50%)',
    },
  })
  const mixed = (themes: Record<string, unknown>): Record<string, string> => ({
    ...withThemes(themes),
    [themeFile('mine')]: MIXED,
  })

  it('shows hex by default: a hex color as written, an oklch color converted, alpha kept', async () => {
    await mount(mixed({}))
    expect(fieldOf('background').value).toBe('#101418')
    expect(fieldOf('primary').value).toBe('#FFF')
    expect(fieldOf('foreground').value).toBe(formatColor('oklch(0.9 0.01 262)', 'hex'))
    expect(fieldOf('foreground').value).toMatch(/^#[0-9a-f]{6}$/)
    expect(fieldOf('border').value).toBe('#ffffff80')
    expect(fieldOf('accent').value).toMatch(/^#[0-9a-f]{8}$/)
  })

  it('shows oklch when asked: an oklch color as written, a hex color converted, alpha kept', async () => {
    await mount(mixed({ colorFormat: 'oklch' }))
    expect(fieldOf('foreground').value).toBe('oklch(0.9 0.01 262)')
    expect(fieldOf('accent').value).toBe('oklch(0.7 0.1 200 / 50%)')
    expect(fieldOf('background').value).toMatch(/^oklch\(/)
    expect(fieldOf('border').value).toMatch(/^oklch\(.* \/ 0\.502\)$/)
    // Every field holds a color a theme file accepts; one a theme may leave out and does is empty.
    for (const field of setFields()) expect(field.value).toMatch(/^oklch\(|^#/)
  })

  it.each(['rgb', 'hsl'] as const)(
    'shows %s when asked: every color converted, alpha kept',
    async (format) => {
      await mount(mixed({ colorFormat: format }))
      const start = format === 'rgb' ? /^rgba?\(/ : /^hsla?\(/
      for (const field of setFields()) expect(field.value).toMatch(start)
      expect(fieldOf('background').value).toBe(formatColor('#101418', format))
      expect(fieldOf('border').value).toBe(formatColor('#ffffff80', format))
      expect(fieldOf('border').value).toMatch(/^(?:rgba|hsla)\(/)
      expect(fieldOf('accent').value).toBe(formatColor('oklch(0.7 0.1 200 / 50%)', format))
    },
  )

  it('changes the fields as soon as the setting changes', async () => {
    await mount(mixed({}))
    expect(fieldOf('foreground').value).toMatch(/^#/)
    settings.themes.colorFormat = 'oklch'
    await flush()
    expect(fieldOf('foreground').value).toBe('oklch(0.9 0.01 262)')
  })
})

describe('ISC-470: the format only changes how colors are shown', () => {
  it('writes no theme file when the setting changes, to any of the four formats and back', async () => {
    await mount(withThemes({}))
    const before = host.files.read(themeFile('mine'))
    for (const format of [...COLOR_FORMATS, 'hex' as const]) {
      settings.themes.colorFormat = format
      await flush()
      await settledThemes()
      expect(host.files.read(themeFile('mine')), format).toBe(before)
    }
  })

  it('keeps an oklch color in the file when what is typed converts to the hex it shows', async () => {
    const original = 'oklch(0.9 0.01 262)'
    const file = JSON.stringify({ base: 'dark', colors: { foreground: original } })
    await mount({ ...withThemes({}), [themeFile('mine')]: file })
    expect(fieldOf('foreground').value).toBe(formatColor(original, 'hex'))
    // The same color in the other format: a draft is made, and nothing is written for it.
    await type('foreground', original)
    await type('foreground', original, 'change')
    await settledThemes()
    await flushThemeColors()
    expect(host.files.read(themeFile('mine'))).toBe(file)
    expect(fieldOf('foreground').value).toBe(formatColor(original, 'hex'))
  })
})

describe('ISC-1240: one color in any form gives the same contrast line', () => {
  const FOREGROUND = '#6b7280'
  const BACKGROUND = '#1a1e24'
  const ratio = contrast(parseColor(FOREGROUND), parseColor(BACKGROUND))

  it.each(COLOR_FORMATS)(
    'reads a pair written as %s with the ratio the hex pair has',
    async (format) => {
      const file = JSON.stringify({
        base: 'dark',
        colors: {
          foreground: formatColor(FOREGROUND, format),
          background: formatColor(BACKGROUND, format),
        },
      })
      await mount(SHOW_WARNINGS(file))
      const lines = [...rowOf('foreground').querySelectorAll('[data-theme-warning]')].map((line) =>
        line.textContent.trim(),
      )
      expect(lines.length).toBeGreaterThan(0)
      expect(lines[0]).toContain(`contrast ${ratio.toFixed(2)}`)
      // The page gets the text as written.
      expect(document.documentElement.style.getPropertyValue('--foreground')).toBe(
        formatColor(FOREGROUND, format),
      )
    },
  )
})

describe('ISC-456: a pair under its floor, with the warnings on', () => {
  const warningsOf = (token: string): string[] =>
    [...rowOf(token).querySelectorAll('[data-theme-warning]')].map((line) =>
      line.textContent.trim(),
    )

  it('says nothing for a theme that passes', async () => {
    await mount(SHOW_WARNINGS())
    expect(document.querySelectorAll('[data-theme-warning]')).toHaveLength(0)
  })

  it('names the pair, the ratio and the floor, writes the value anyway, and clears when fixed', async () => {
    await mount(SHOW_WARNINGS())
    await type('foreground', '#111418')
    await settledThemes()
    expect(fileColors('mine').foreground).toBe('#111418')
    const lines = warningsOf('foreground')
    expect(lines.length).toBeGreaterThan(0)
    expect(lines[0]).toMatch(/on .*contrast \d+\.\d{2}.* at least 7/)
    expect(warningsOf('background').length).toBeGreaterThan(0)
    await type('foreground', '#f0f0f0')
    await settledThemes()
    expect(warningsOf('foreground')).toEqual([])
    expect(warningsOf('background')).toEqual([])
  })

  it('checks a pair through the base for the tokens the file leaves out', async () => {
    // Only the page is overridden: it is made as light as the base's light text.
    await mount(SHOW_WARNINGS('{ "base": "dark", "colors": { "background": "#eeeeee" } }'))
    expect(warningsOf('foreground').length).toBeGreaterThan(0)
    expect(warningsOf('background').length).toBeGreaterThan(0)
  })
})

describe('ISC-465: the warnings are hidden by default', () => {
  const LOW = '{ "base": "dark", "colors": { "background": "#eeeeee" } }'

  it('is true by default, and shows no contrast line for a pair under its floor', async () => {
    expect(settings.themes.hideContrastWarnings).toBe(true)
    await mount({ ...SELECT_MINE, [themeFile('mine')]: LOW })
    expect(document.querySelectorAll('[data-theme-warning]')).toHaveLength(0)
  })

  it('shows the lines when the setting is false, and hides them again when it is true', async () => {
    await mount(SHOW_WARNINGS(LOW))
    expect(document.querySelectorAll('[data-theme-warning]').length).toBeGreaterThan(0)
    settings.themes.hideContrastWarnings = true
    await flush()
    expect(document.querySelectorAll('[data-theme-warning]')).toHaveLength(0)
  })

  it('still writes a color that brings a pair under its floor, whatever the setting', async () => {
    await mount(SELECT_MINE)
    await type('foreground', '#111418')
    await settledThemes()
    expect(fileColors('mine').foreground).toBe('#111418')
  })
})

describe('ISC-480: Reset a color to its palette', () => {
  const resetOf = (token: string): HTMLElement | null =>
    rowOf(token).querySelector<HTMLElement>('[data-theme-reset]')

  it('shows a reset button on a color that differs from the base, and none on one that equals it or is left out', async () => {
    const equal = baseColorOf('dark', 'foreground') ?? ''
    await mount({
      [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
      [themeFile('mine')]: JSON.stringify({
        base: 'dark',
        colors: { background: '#101418', foreground: equal },
      }),
    })
    expect(resetOf('background')).not.toBeNull()
    expect(resetOf('foreground')).toBeNull()
    expect(resetOf('primary')).toBeNull()
  })

  it('takes a color that is the same one in another format as equal', async () => {
    const hex = formatColor(baseColorOf('dark', 'primary') ?? '', 'hex')
    await mount({
      [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
      [themeFile('mine')]: JSON.stringify({ base: 'dark', colors: { primary: hex } }),
    })
    expect(resetOf('primary')).toBeNull()
  })

  it('writes the palette color back as hex, in any chosen format, and the button goes', async () => {
    await mount(withThemes({ colorFormat: 'oklch' }))
    expect(resetOf('background')).not.toBeNull()
    resetOf('background')?.click()
    await flush()
    await settledThemes()
    await flush()
    expect(fileColors('mine').background).toBe(toHexColor(baseColorOf('dark', 'background') ?? ''))
    expect(fileColors('mine').background).toMatch(/^#[0-9a-f]{6}$/)
    expect(resetOf('background')).toBeNull()
  })

  it('shows the button on a color just typed, and it undoes it', async () => {
    await mount(SELECT_MINE)
    await type('primary', '#ff8800')
    await settledThemes()
    await flush()
    expect(resetOf('primary')).not.toBeNull()
    resetOf('primary')?.click()
    await flush()
    await settledThemes()
    await flush()
    expect(resetOf('primary')).toBeNull()
  })
})

describe('ISC-1578: Selection foreground, a color a theme may leave out', () => {
  const clearOf = (): HTMLElement | null =>
    rowOf('selection-foreground').querySelector<HTMLElement>('[data-theme-clear]')
  const isSet = (): boolean => document.documentElement.hasAttribute('data-selection-foreground')

  it('reads Not set with no Clear button, takes a typed color, and loses it to an empty field', async () => {
    await mount(SELECT_MINE)
    expect(fieldOf('selection-foreground').value).toBe('')
    expect(fieldOf('selection-foreground').placeholder).toBe('Not set')
    expect(clearOf()).toBeNull()
    expect(rowOf('selection-foreground').querySelector('[data-theme-reset]')).toBeNull()
    expect(isSet()).toBe(false)

    await type('selection-foreground', '#101010')
    await settledThemes()
    await flush()
    expect(fileColors('mine')['selection-foreground']).toBe('#101010')
    expect(isSet()).toBe(true)
    expect(clearOf()).not.toBeNull()

    await type('selection-foreground', '')
    await settledThemes()
    await flush()
    expect('selection-foreground' in fileColors('mine')).toBe(false)
    expect(fileColors('mine').background).toBe('#101418')
    expect(rowOf('selection-foreground').querySelector('[data-theme-error]')).toBeNull()
    expect(isSet()).toBe(false)
    expect(fieldOf('selection-foreground').value).toBe('')
  })

  it('takes the color out of the file with its Clear button', async () => {
    await mount({
      [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
      [themeFile('mine')]: JSON.stringify({
        base: 'dark',
        colors: { background: '#101418', 'selection-foreground': '#202020' },
      }),
    })
    expect(isSet()).toBe(true)
    clearOf()?.click()
    await flush()
    await settledThemes()
    await flush()
    expect('selection-foreground' in fileColors('mine')).toBe(false)
    expect(isSet()).toBe(false)
    expect(clearOf()).toBeNull()
  })

  it('still refuses an empty field for a color every theme has', async () => {
    await mount(SELECT_MINE)
    await type('primary', '')
    expect(rowOf('primary').querySelector('[data-theme-error]')).not.toBeNull()
  })
})

describe('ISC-1580 and ISC-1581: a copy button in every color field', () => {
  const copyOf = (token: string): HTMLButtonElement => {
    const button = rowOf(token).querySelector<HTMLButtonElement>('[data-theme-copy-color]')
    if (button === null) throw new Error(`no copy button for ${token}`)
    return button
  }

  it('sits inside the end of every field, with the copy icon of code blocks, a hint and a label', async () => {
    await mount(SELECT_MINE)
    const rows = document.querySelectorAll<HTMLElement>('[data-theme-token]')
    expect(rows.length).toBe(THEME_TOKENS.length)
    for (const row of rows) {
      const field = row.querySelector<HTMLInputElement>('[data-theme-text]')
      const button = row.querySelector<HTMLButtonElement>('[data-theme-copy-color]')
      expect(button, row.dataset.themeToken).not.toBeNull()
      // The field and the button share one box: the button is placed over the field's right end,
      // and the field keeps room for it so the text stops short of it.
      expect(button?.parentElement).toBe(field?.parentElement)
      expect(button?.parentElement?.classList.contains('relative')).toBe(true)
      expect(button?.className).toMatch(/\babsolute\b/)
      expect(button?.className).toMatch(/\bright-/)
      expect(field?.className).toMatch(/\bpr-8\b/)
    }
    const button = copyOf('background')
    expect(button.getAttribute('aria-label')).toBe('Copy Background')
    // A HoverHint's trigger, never a native title.
    expect(button.hasAttribute('data-state')).toBe(true)
    expect(button.hasAttribute('title')).toBe(false)
    // Lucide's copy icon: the shapes the code block button draws (codeCopy.ts).
    const svg = button.querySelector('svg')
    expect(svg?.querySelector('rect[width="14"][height="14"][x="8"][y="8"]')).not.toBeNull()
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(
      'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    )
  })

  it('puts the field’s text on the clipboard as shown, and keeps its icon after', async () => {
    await mount(withThemes({ colorFormat: 'oklch' }))
    copyOf('background').click()
    await flush()
    expect(host.clipboard.at(-1)).toBe(fieldOf('background').value)
    expect(host.clipboard.at(-1)).toMatch(/^oklch\(/)

    // A color typed and not yet accepted is what the field shows, so it is what is copied.
    const field = fieldOf('primary')
    field.value = '#abcdef'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const before = copyOf('primary').innerHTML
    copyOf('primary').click()
    await flush()
    expect(host.clipboard.at(-1)).toBe('#abcdef')
    await new Promise((resolve) => setTimeout(resolve, 1600))
    expect(copyOf('primary').innerHTML).toBe(before)
    expect(copyOf('primary').hasAttribute('data-copied')).toBe(false)
    // Copying wrote no theme file.
    expect(fileColors('mine').primary).toBeUndefined()
  })

  it('is off for an empty field, so it never empties the clipboard', async () => {
    await mount(SELECT_MINE)
    host.clipboardText = 'kept'
    const field = fieldOf('primary')
    field.value = ''
    field.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(copyOf('primary').disabled).toBe(true)
    copyOf('primary').click()
    await flush()
    expect(host.clipboard).toEqual([])
    expect(host.clipboardText).toBe('kept')
    // A field with text has it on again.
    expect(copyOf('background').disabled).toBe(false)
  })
})

describe('ISC-1270: the Sheet says nothing about the theme it is based on', () => {
  it('shows no "Based on" text for a theme of the user\'s, whatever its base', async () => {
    await mount(SELECT_MINE)
    expect(document.querySelector('[data-theme-base]')).toBeNull()
    expect(document.querySelector('[data-theme-base-name]')).toBeNull()
    expect(document.querySelector('[data-theme-colors]')?.textContent).not.toContain('Based on')
  })

  it('shows none for a base of Sepia either, and its Reset still names the base', async () => {
    await mount({
      [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
      [themeFile('mine')]:
        '{ "name": "Mine", "base": "sepia", "colors": { "background": "#101418" } }',
    })
    expect(document.querySelector('[data-theme-colors]')?.textContent).not.toContain('Based on')
    expect(document.querySelector('[data-theme-reset]')).not.toBeNull()
  })

  it('is not there for a built-in theme', async () => {
    await mount()
    expect(document.querySelector('[data-theme-base]')).toBeNull()
  })
})

describe('ISC-1253 and ISC-1272: the token name, the lines between colors and the space between the groups', () => {
  it('puts the name of every token at the right end of the line its label is on', async () => {
    await mount(SELECT_MINE)
    const rows = [...document.querySelectorAll<HTMLElement>('[data-theme-token]')]
    expect(rows.length).toBe(THEME_TOKENS.length)
    for (const row of rows) {
      const label = row.querySelector('[data-theme-token-label]')
      const name = row.querySelector('[data-theme-token-name]')
      const token = row.dataset.themeToken ?? ''
      expect(name?.textContent.trim(), token).toBe(`--${token}`)
      // One line holds the label and the name: the label first, the name last and pushed right.
      const line = label?.closest('.col-span-full')
      expect(line?.contains(name ?? null), token).toBe(true)
      expect(name?.className, token).toContain('ml-auto')
      expect(name?.className, token).toContain('shrink-0')
      expect(line?.className, token).toContain('flex')
      const parts = [...(line?.children ?? [])]
      expect(parts[0]?.querySelector('[data-theme-token-label]') ?? parts[0], token).toBe(label)
      expect(parts.at(-1), token).toBe(name)
    }
  })

  // ISC-1333: the 24px icon takes back the 4px it is taller than the 20px label line, so a color
  // with a Reset is as tall as one without (72px against 76px in the real page before the fix).
  it('gives the Reset button a negative margin so the color row keeps its height', async () => {
    await mount(SELECT_MINE)
    const reset = document.querySelector('[data-theme-reset]')
    expect(reset?.classList.contains('size-6')).toBe(true)
    expect(reset?.classList.contains('-my-0.5')).toBe(true)
  })

  it('keeps the name on the right when a color has a Reset button', async () => {
    await mount(SELECT_MINE)
    const withReset = document.querySelector<HTMLElement>(
      '[data-theme-token]:has([data-theme-reset])',
    )
    if (withReset === null) throw new Error('no token with a Reset')
    const line = withReset.querySelector('[data-theme-token-label]')?.closest('.col-span-full')
    expect([...(line?.children ?? [])].at(-1)).toBe(
      withReset.querySelector('[data-theme-token-name]'),
    )
    expect(line?.querySelector('[data-theme-reset]')).not.toBeNull()
  })

  it('puts 4rem between the groups, twice the 2rem of T13 (ISC-1272)', async () => {
    await mount(SELECT_MINE)
    const groups = [...document.querySelectorAll<HTMLElement>('[data-theme-group]')]
    expect(groups.length).toBeGreaterThan(3)
    // mt-16 is 4rem; the first group sits right under the Filter, so it keeps a small margin.
    for (const group of groups) {
      expect(group.className.split(/\s+/)).toContain('mt-16')
      expect(group.className.split(/\s+/)).not.toContain('mt-8')
    }
    expect(groups[0]?.className).toContain('first:mt-2')
  })

  it('has no line between one color and the next, and one line closing each group (ISC-1272)', async () => {
    await mount(SELECT_MINE)
    const tokens = [...document.querySelectorAll<HTMLElement>('[data-theme-token]')]
    expect(tokens.length).toBeGreaterThan(20)
    for (const token of tokens)
      expect(token.className, token.dataset.themeToken).not.toMatch(/\bborder-b\b/)
    const groups = [...document.querySelectorAll<HTMLElement>('[data-theme-group]')]
    for (const group of groups) {
      expect(group.className.split(/\s+/), group.dataset.themeGroup).toEqual(
        expect.arrayContaining(['border-b', 'border-border']),
      )
    }
  })
})

describe('ISC-540: a token says where the app uses it', () => {
  async function hover(element: Element | null | undefined): Promise<void> {
    if (!element) throw new Error('nothing to hover')
    element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    await flush()
  }
  const labelOf = (token: string): Element | null =>
    document.querySelector(`[data-theme-token="${token}"] [data-theme-token-label]`)
  const hint = (): string =>
    document.body.querySelector('[data-hover-hint]')?.textContent?.trim() ?? ''

  it('shows the sentence of --destructive-foreground when its name is hovered', async () => {
    await mount(SELECT_MINE)
    await hover(labelOf('destructive-foreground'))
    expect(hint()).toContain(usageOf('destructive-foreground'))
    expect(hint()).toContain('close-window button')
  })

  it.each(['background', 'primary', 'syntax-keyword', 'drop-preview'])(
    'shows the sentence of %s',
    async (token) => {
      await mount(SELECT_MINE)
      await hover(labelOf(token))
      expect(hint()).toContain(usageOf(token))
      expect(hint().length).toBeGreaterThan(10)
    },
  )

  it('puts the hover on the name of every token, so each row has one', async () => {
    await mount(SELECT_MINE)
    const rows = [...document.querySelectorAll<HTMLElement>('[data-theme-token]')]
    expect(rows.length).toBe(THEME_TOKENS.length)
    for (const row of rows) {
      const label = row.querySelector('[data-theme-token-label]')
      expect(label, row.dataset.themeToken).not.toBeNull()
      // A name that wraps onto two lines needs a box for a hit area, not an inline span's lines.
      expect(label?.classList.contains('inline-block'), row.dataset.themeToken).toBe(true)
    }
  })
})
describe('the color picker popover (ISC-492 to ISC-496)', () => {
  const COLORS: Record<string, string> = {
    background: '#101418',
    'scrollbar-thumb': 'oklch(0.6 0.014 262 / 38%)',
    primary: 'oklch(0.8 0.4 150)',
    caret: '#3366cc',
  }
  const files = (extra: Record<string, unknown> = {}): Record<string, string> => ({
    [MOCK_SETTINGS_FILE]: JSON.stringify({ theme: 'mine', ...extra }),
    [themeFile('mine')]: JSON.stringify({ base: 'dark', colors: COLORS }),
  })
  const swatchOf = (token: string): HTMLButtonElement => {
    const button = rowOf(token).querySelector<HTMLButtonElement>('[data-theme-picker]')
    if (button === null) throw new Error(`no swatch button for ${token}`)
    return button
  }
  const panel = (): HTMLElement => {
    const found = document.querySelector<HTMLElement>('[data-theme-picker-content]')
    if (found === null) throw new Error('the popover is not open')
    return found
  }
  const part = (selector: string): HTMLElement => {
    const found = panel().querySelector<HTMLElement>(selector)
    if (found === null) throw new Error(`no ${selector} in the popover`)
    return found
  }
  const areaThumb = (): HTMLElement => part('[data-picker-area-thumb]')
  const hueThumb = (): HTMLElement => part('[data-picker-hue] [role="slider"]')
  const alphaThumb = (): HTMLElement => part('[data-picker-alpha] [role="slider"]')
  const opacityField = (): HTMLInputElement => part('[data-picker-opacity]') as HTMLInputElement
  const now = (thumb: HTMLElement): number => Number(thumb.getAttribute('aria-valuenow'))

  async function openPicker(token: string): Promise<void> {
    swatchOf(token).click()
    await flush()
    panel()
  }
  async function closeWithEscape(): Promise<void> {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
  }
  async function press(el: Element, key: string, shiftKey = false): Promise<void> {
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }),
    )
    await nextTick()
  }
  const pageColor = (token: string): ReturnType<typeof parseColor> =>
    parseColor(document.documentElement.style.getPropertyValue(`--${token}`))
  const pageHex = (token: string): string => toHexString(pageColor(token))
  const hsvOf = (value: string): { h: number; s: number; v: number } =>
    toHsv(tryParseColor(value) ?? parseColor('#000000'))
  /** The saturation and brightness the area holds are whole percents, so a step lands on one. */
  const expectedHex = (h: number, s: number, v: number, alpha = 1): string =>
    toHexString(fromHsv({ h, s, v }, alpha))
  async function setOpacity(text: string): Promise<void> {
    const field = opacityField()
    field.value = text
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await flush()
  }

  // A pointer in jsdom: no layout, no pointer capture. The area is 200 by 100.
  const proto = Element.prototype as unknown as Record<string, unknown>
  const saved: Record<string, unknown> = {}
  beforeEach(() => {
    for (const name of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture'])
      saved[name] = proto[name]
    proto.setPointerCapture = (): void => undefined
    proto.hasPointerCapture = (): boolean => true
    proto.releasePointerCapture = (): void => undefined
  })
  afterEach(async () => {
    // A color changed in a test is written a moment later; it must not land in the next test's file.
    await flushThemeColors()
    await settledThemes()
    for (const [name, value] of Object.entries(saved)) proto[name] = value
    // A popover left open keeps its portal in the page; the next test must not find it.
    for (const left of document.querySelectorAll('[data-theme-picker-content]'))
      (left.closest('[data-reka-popper-content-wrapper]') ?? left).remove()
  })
  function stubSize(el: HTMLElement, width: number, height: number): void {
    el.getBoundingClientRect = (): DOMRect => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
  }
  async function pointer(target: Element, type: string, x: number, y: number): Promise<void> {
    const event = new MouseEvent(type, {
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      button: 0,
    })
    Object.defineProperty(event, 'pointerId', { value: 1 })
    target.dispatchEvent(event)
    await nextTick()
  }
  async function drag(target: HTMLElement, points: [number, number][]): Promise<void> {
    const [first, ...rest] = points
    if (first === undefined) return
    await pointer(target, 'pointerdown', first[0], first[1])
    for (const [x, y] of rest) await pointer(target, 'pointermove', x, y)
    await pointer(target, 'pointerup', points.at(-1)?.[0] ?? 0, points.at(-1)?.[1] ?? 0)
  }

  it('gives every color one button that opens it, with no native input and no field in the row', async () => {
    await mount(files())
    const buttons = [...document.querySelectorAll('[data-theme-picker]')]
    expect(buttons).toHaveLength(THEME_TOKENS.length)
    expect(buttons.every((one) => one.tagName === 'BUTTON')).toBe(true)
    expect(document.querySelector('input[type="color"]')).toBeNull()
    expect(document.querySelector('[data-theme-opacity]')).toBeNull()
    expect(swatchOf('background').querySelector('.color-checker')).not.toBeNull()
    await openPicker('background')
    for (const selector of [
      '[data-picker-area]',
      '[data-picker-hue]',
      '[data-picker-alpha]',
      '[data-picker-opacity]',
    ])
      expect(panel().querySelector(selector), selector).not.toBeNull()
  })

  it('closes on Escape and puts the focus back on the swatch', async () => {
    await mount(files())
    await openPicker('background')
    await closeWithEscape()
    expect(document.querySelector('[data-theme-picker-content]')).toBeNull()
    expect(document.activeElement).toBe(swatchOf('background'))
  })

  it.each(Object.keys(COLORS))(
    'changes nothing when %s is opened and closed untouched',
    async (token) => {
      await mount(files())
      const before = host.files.read(themeFile('mine'))
      await openPicker(token)
      const color = tryParseColor(COLORS[token] ?? '')
      if (color === null) throw new Error('bad test color')
      // The popover shows the token's color: its opacity, and its hue unless it is a grey.
      expect(opacityField().value).toBe(String(Math.round(color.alpha * 100)))
      expect(Math.abs(now(hueThumb()) - hsvOf(COLORS[token] ?? '').h)).toBeLessThan(1)
      await closeWithEscape()
      await flushThemeColors()
      await settledThemes()
      expect(host.files.read(themeFile('mine'))).toBe(before)
    },
  )

  it('moves saturation and brightness from the keyboard, ten at a time with Shift', async () => {
    await mount(files())
    const before = hsvOf('#3366cc')
    await openPicker('caret')
    const wholeS = Math.round(before.s * 100)
    const wholeV = Math.round(before.v * 100)
    await press(areaThumb(), 'ArrowRight')
    expect(pageHex('caret')).toBe(expectedHex(before.h, (wholeS + 1) / 100, wholeV / 100))
    await press(areaThumb(), 'ArrowUp', true)
    expect(pageHex('caret')).toBe(
      expectedHex(before.h, (wholeS + 1) / 100, Math.min(1, (wholeV + 10) / 100)),
    )
  })

  it('moves the hue and the opacity from the keyboard, and the page follows', async () => {
    await mount(files())
    const before = hsvOf('#3366cc')
    await openPicker('caret')
    await press(hueThumb(), 'ArrowRight')
    const hue = now(hueThumb())
    expect(Math.abs(hue - (before.h + 1))).toBeLessThan(1.01)
    expect(pageHex('caret')).toBe(expectedHex(hue, before.s, before.v))
    await press(alphaThumb(), 'ArrowLeft')
    expect(opacityField().value).toBe('99')
    expect(pageColor('caret').alpha).toBeCloseTo(0.99, 2)
    await press(alphaThumb(), 'Home')
    expect(opacityField().value).toBe('0')
    expect(pageColor('caret').alpha).toBe(0)
    await press(alphaThumb(), 'End')
    expect(opacityField().value).toBe('100')
    expect(pageColor('caret').alpha).toBe(1)
  })

  it('shows each change on the page at once and writes the last one when the popover closes', async () => {
    await mount(files())
    const before = hsvOf('#3366cc')
    await openPicker('caret')
    for (let step = 0; step < 3; step++) await press(areaThumb(), 'ArrowLeft')
    const wanted = expectedHex(
      before.h,
      (Math.round(before.s * 100) - 3) / 100,
      Math.round(before.v * 100) / 100,
    )
    expect(pageHex('caret')).toBe(wanted)
    expect(fileColors('mine').caret).toBe('#3366cc')
    await closeWithEscape()
    await settledThemes()
    expect(fileColors('mine').caret).toBe(wanted)
  })

  it.each(['oklch', 'rgb', 'hsl'] as const)(
    'follows a pointer drag on the area and writes one value in %s',
    async (format) => {
      await mount(files({ themes: { colorFormat: format } }))
      const before = hsvOf('#3366cc')
      await openPicker('caret')
      const area = part('[data-picker-area]')
      stubSize(area, 200, 100)
      await drag(area, [
        [100, 50],
        [150, 25],
        [200, 0],
      ])
      expect(areaThumb().getAttribute('aria-valuetext')).toBe('Saturation 100, Brightness 100')
      expect(pageHex('caret')).toBe(expectedHex(before.h, 1, 1))
      await closeWithEscape()
      await settledThemes()
      // Hex whatever the format shown: the picker is asked for hex (ISC-1275).
      expect(fileColors('mine').caret).toMatch(/^#[0-9a-f]{6}$/)
      expect(toHexString(parseColor(fileColors('mine').caret ?? ''))).toBe(
        expectedHex(before.h, 1, 1),
      )
    },
  )

  it('gives alpha to an opaque color, and 100 percent writes none', async () => {
    await mount(files())
    await openPicker('background')
    await setOpacity('50')
    await flushThemeColors()
    await settledThemes()
    expect(fileColors('mine').background).toMatch(/^#[0-9a-f]{6}80$/)
    await setOpacity('100')
    await flushThemeColors()
    await settledThemes()
    expect(fileColors('mine').background).toMatch(/^#[0-9a-f]{6}$/)
  })

  it.each(['oklch', 'rgb', 'hsl'] as const)(
    'writes the opacity as an 8-digit hex when %s is shown',
    async (format) => {
      await mount(files({ themes: { colorFormat: format } }))
      await openPicker('background')
      await setOpacity('50')
      await flushThemeColors()
      await settledThemes()
      expect(fileColors('mine').background).toMatch(/^#[0-9a-f]{6}80$/)
    },
  )

  it('refuses an opacity outside 0 to 100, or not a number, and puts the shown one back', async () => {
    await mount(files())
    const before = host.files.read(themeFile('mine'))
    await openPicker('scrollbar-thumb')
    for (const bad of ['150', '-5', 'abc', '']) {
      await setOpacity(bad)
      expect(opacityField().value, bad).toBe('38')
    }
    await flushThemeColors()
    await settledThemes()
    expect(host.files.read(themeFile('mine'))).toBe(before)
  })

  it('keeps the hue chosen while the color is black, and uses it when brightness comes back', async () => {
    await mount(files())
    await openPicker('caret')
    const area = part('[data-picker-area]')
    stubSize(area, 200, 100)
    await drag(area, [[0, 100]])
    expect(areaThumb().getAttribute('aria-valuetext')).toBe('Saturation 0, Brightness 0')
    const start = now(hueThumb())
    for (let step = 0; step < 20; step++) await press(hueThumb(), 'ArrowRight')
    const hue = now(hueThumb())
    expect(hue).toBeGreaterThan(start + 15)
    await drag(area, [[200, 0]])
    expect(pageHex('caret')).toBe(expectedHex(hue, 1, 1))
  })

  it('does not read its own write back: the hue stays where it was while the area is dragged', async () => {
    await mount(files())
    await openPicker('caret')
    const hue = now(hueThumb())
    const area = part('[data-picker-area]')
    stubSize(area, 200, 100)
    // A very pale, dark color: its 8-bit rounding would move a hue read back from it.
    await drag(area, [
      [100, 50],
      [6, 95],
      [4, 94],
    ])
    expect(now(hueThumb())).toBe(hue)
  })

  it('follows a value typed in the row while it is open', async () => {
    await mount(files())
    await openPicker('caret')
    await type('caret', '#ff0000')
    expect(now(hueThumb())).toBe(0)
    expect(areaThumb().getAttribute('aria-valuetext')).toBe('Saturation 100, Brightness 100')
    expect(opacityField().value).toBe('100')
    await type('caret', '#00ff0080')
    expect(now(hueThumb())).toBe(120)
    expect(opacityField().value).toBe('50')
  })
})

describe('ISC-1417: Markdown source token group and live Source view + minimap updates', () => {
  async function hover(element: Element | null | undefined): Promise<void> {
    if (!element) throw new Error('nothing to hover')
    element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    await flush()
  }

  it('lists the Markdown source group with all 11 --source-* tokens and their hover usage hints', async () => {
    await mount(SELECT_MINE)
    const group = document.querySelector<HTMLElement>('[data-theme-group="source"]')
    expect(group).not.toBeNull()
    expect(group?.querySelector('h3')?.textContent.trim()).toBe('Markdown source')

    const sourceTokens = tokensOf('source')
    expect(sourceTokens).toHaveLength(11)
    const rendered = [...(group?.querySelectorAll('[data-theme-token]') ?? [])].map((row) =>
      row.getAttribute('data-theme-token'),
    )
    expect(rendered).toEqual(sourceTokens.map((token) => token.name))

    for (const token of sourceTokens) {
      const label = rowOf(token.name).querySelector('[data-theme-token-label]')
      label?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }))
      await hover(label)
      const hints = [...document.body.querySelectorAll('[data-hover-hint]')].map(
        (el) => el.textContent?.trim() ?? '',
      )
      const expected = usageOf(token.name)
      expect(expected, token.name).toBe(THEME_TOKEN_USAGE[token.name])
      expect(expected.length, token.name).toBeGreaterThan(10)
      expect(
        hints.some((text) => text.includes(expected)),
        token.name,
      ).toBe(true)
    }
  })

  it('supports per-color reset for overridden --source-* tokens back to the base palette', async () => {
    await mount({
      [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
      [themeFile('mine')]: JSON.stringify({
        base: 'dark',
        colors: { 'source-heading': '#ff00aa' },
      }),
    })
    expect(document.documentElement.style.getPropertyValue('--source-heading')).toBe('#ff00aa')
    const reset = rowOf('source-heading').querySelector<HTMLElement>('[data-theme-reset]')
    expect(reset).not.toBeNull()
    reset?.click()
    await flush()
    await settledThemes()
    await flush()
    const expected = toHexColor(baseColorOf('dark', 'source-heading') ?? '')
    expect(fileColors('mine')['source-heading']).toBe(expected)
    expect(document.documentElement.style.getPropertyValue('--source-heading')).toBe(expected)
    expect(rowOf('source-heading').querySelector('[data-theme-reset]')).toBeNull()
  })

  it('updates --source-heading on the root immediately and live-updates open Source views and minimaps', async () => {
    await mount(SELECT_MINE)

    // Mount a real Markdown Source view (`PaneEditor` in `source` mode) and a Source minimap view.
    const savedClientRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
    const savedBoundingRect = Object.getOwnPropertyDescriptor(
      Range.prototype,
      'getBoundingClientRect',
    )
    const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
    Range.prototype.getClientRects = (): DOMRectList => empty
    Range.prototype.getBoundingClientRect = (): DOMRect => new DOMRect()

    const paneHost = document.createElement('div')
    const minimapHost = document.createElement('div')
    document.body.append(paneHost, minimapHost)
    const pane = new PaneEditor(paneHost)
    let minimapView: EditorView | undefined

    try {
      const opened: OpenedFile = {
        id: 1,
        path: '/t/sample.md',
        name: 'sample.md',
        encoding: 'utf-8',
        bom: false,
        readOnly: null,
        size: 18,
        hash: '0'.repeat(32),
        kind: 'markdown',
        text: '# Heading\n\nBody',
        endings: uniformEndings(),
      }
      const doc = new Document(opened, () => undefined)
      pane.show(doc.followerFor('main'), false, false, 'source')
      const sourceView = pane.view
      if (sourceView === undefined) throw new Error('Source pane view did not mount')
      ensureSyntaxTree(sourceView.state, sourceView.state.doc.length, 5000)

      let painted: { color: string }[] = []
      let drawings = 0
      const context = {
        fillStyle: '',
        clearRect: (): void => {
          drawings++
          painted = []
        },
        fillRect(): void {
          painted.push({ color: this.fillStyle })
        },
      }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        context as unknown as CanvasRenderingContext2D,
      )
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 900)
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 400)
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => 4000)

      const minimapState = createFollowerState({
        doc: Text.of(['# Heading', '', 'Body']),
        parser: true,
        extensions: [minimap()],
      })
      minimapView = createView(minimapHost, minimapState)
      const raw = previewEffect(minimapView.state, false)
      if (raw !== null) minimapView.dispatch({ effects: raw })
      ensureSyntaxTree(minimapView.state, minimapView.state.doc.length, 5000)
      await new Promise((resolve) => setTimeout(resolve, 60))

      const drawingsBeforeEdit = drawings
      // Type an updated --source-heading color in the Theme Editor (applies to root and file).
      await type('source-heading', '#2288ee')
      await settledThemes()

      // Root CSS variable updates immediately.
      expect(document.documentElement.style.getPropertyValue('--source-heading')).toBe('#2288ee')
      expect(fileColors('mine')['source-heading']).toBe('#2288ee')

      // Open Source view tab reads the updated --source-heading immediately.
      const headingText = [...sourceView.contentDOM.querySelectorAll('span')].find(
        (el) => el.textContent === ' Heading',
      )
      if (headingText === undefined) throw new Error('missing Source heading span')
      expect(getComputedStyle(headingText).color).toBe('rgb(34, 136, 238)')

      // Open Source minimap observes root style mutation, clears its cache, and repaints with the new color.
      await vi.waitFor(() => expect(drawings).toBeGreaterThan(drawingsBeforeEdit), {
        timeout: 5000,
      })
      expect(painted.map((block) => block.color)).toContain('rgb(34, 136, 238)')
    } finally {
      vi.restoreAllMocks()
      if (savedClientRects === undefined) {
        delete (Range.prototype as { getClientRects?: unknown }).getClientRects
      } else {
        Object.defineProperty(Range.prototype, 'getClientRects', savedClientRects)
      }
      if (savedBoundingRect === undefined) {
        delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
      } else {
        Object.defineProperty(Range.prototype, 'getBoundingClientRect', savedBoundingRect)
      }
      minimapView?.destroy()
      pane.destroy()
      paneHost.remove()
      minimapHost.remove()
    }
  })

  it('shows a muted description under the Markdown source group heading and omits it on other groups (ISC-1423)', async () => {
    await mount(SELECT_MINE)
    const sourceGroup = document.querySelector('[data-theme-group="source"]')
    const heading = sourceGroup?.querySelector('[data-sub-group-heading]')
    const description = sourceGroup?.querySelector('[data-theme-group-description]')
    expect(heading?.textContent.trim()).toBe('Markdown source')
    expect(description).not.toBeNull()
    expect(heading?.nextElementSibling).toBe(description)
    expect(description?.className).toContain('text-xs')
    expect(description?.className).toContain('text-muted-foreground')
    expect(description?.textContent).toContain('Source view')
    expect(description?.textContent).toContain('Live Preview')
    expect(description?.textContent).toContain('Reading view')

    for (const id of ['core', 'sidebar', 'chrome', 'editor', 'syntax', 'callouts']) {
      expect(
        document.querySelector(`[data-theme-group="${id}"] [data-theme-group-description]`),
        id,
      ).toBeNull()
    }
  })
})
