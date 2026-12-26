// @vitest-environment jsdom
/**
 * The sub-groups of the Settings screen (P8-T5, ISC-462 to ISC-464 and ISC-466): Interface, Fonts,
 * Window and Themes in Appearance, the color groups of the theme Sheet, the groups of the Keyboard page. They
 * share one heading, drawn in the theme's primary color, so a group stands apart from the page title
 * and from the labels of its rows. jsdom has no stylesheet, so the color is checked as the class
 * that means `--primary`; the drawn color is measured in the real window.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { resetDocuments } from '@/documents/store'
import { loadKeybindings, resetKeybindingsState } from '@/features/keybindings/store'
import SettingsView from '@/features/settings/SettingsView.vue'
import { loadSettings, resetSettingsState, watchSettingsFile } from '@/features/settings/store'
import {
  loadThemes,
  openThemeSheet,
  resetThemesState,
  watchThemesFolder,
} from '@/features/themes/store'
import { resetSettings, settings } from '@/lib/settings'
import type { SettingsCategory } from '@/lib/settingsCategories'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_SETTINGS_FILE,
  MOCK_THEMES_FOLDER,
  type MockHost,
} from '@/platform/mock'
import { clearCommands } from '@/workbench/commands'
import { registerDefaultCommands } from '@/workbench/defaultCommands'
import { openSettingsTab, resetWorkbench } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'
import { parseJsonc } from '../helpers/jsonc'

// The select opens on a pointer press and moves with pointer capture, which jsdom does not have.
Object.assign(HTMLElement.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let screen: { app: App; root: HTMLElement } | undefined
let removeCommands: (() => void) | undefined
const stops: (() => void)[] = []

const MINE = JSON.stringify({ base: 'dark', colors: { background: '#101418' } })
const SELECT_MINE = {
  [MOCK_SETTINGS_FILE]: '{ "theme": "mine" }',
  [`${MOCK_THEMES_FOLDER}/mine.json`]: MINE,
}

async function mountScreen(
  category: SettingsCategory,
  files: Record<string, string> = {},
): Promise<void> {
  host = createMockHost({ files })
  setHost(host)
  await loadSettings()
  await loadThemes()
  await loadKeybindings()
  stops.push(await watchSettingsFile(), await watchThemesFolder())
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(SettingsView, { tabId: openSettingsTab(category) })
  app.mount(root)
  screen = { app, root }
  await flush()
}

beforeEach(() => {
  clearCommands()
  removeCommands = registerDefaultCommands()
  resetSettings()
  resetSettingsState()
  resetThemesState()
  resetKeybindingsState()
  document.documentElement.className = 'dark'
  document.documentElement.removeAttribute('style')
})

afterEach(() => {
  while (stops.length > 0) stops.pop()?.()
  screen?.app.unmount()
  screen?.root.remove()
  screen = undefined
  document.body.replaceChildren()
  removeCommands?.()
  clearCommands()
  resetDocuments()
  resetWorkbench()
  setHost(undefined)
})

const headings = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-sub-group-heading]'),
]
const texts = (): string[] => headings().map((heading) => heading.textContent.trim())
const pageTitle = (): HTMLElement => {
  const title = document.querySelector<HTMLElement>('[data-settings-heading]')
  if (title === null) throw new Error('no page title')
  return title
}

describe('ISC-462: every sub-group heading is drawn in the primary color', () => {
  it('on Appearance: Interface, Fonts and Themes (ISC-1291); the seven color groups in the Sheet', async () => {
    await mountScreen('appearance', SELECT_MINE)
    expect(texts()).toEqual(['Interface', 'Fonts', 'Themes'])
    openThemeSheet()
    await flush()
    expect(texts()).toEqual([
      'Interface',
      'Fonts',
      'Themes',
      'Core',
      'Sidebar',
      'Chrome',
      'Editor',
      'Syntax',
      'Callouts',
      'Markdown source',
    ])
    for (const heading of headings()) {
      expect(heading.classList.contains('text-primary')).toBe(true)
      expect(heading.classList.contains('text-foreground')).toBe(false)
    }
  })

  it('ISC-653 on Files and workspace: a Git heading over the two git rows, and nothing over the rest', async () => {
    await mountScreen('files')
    expect(texts()).toEqual(['Git'])
    expect(headings()[0]?.classList.contains('text-primary')).toBe(true)
    const rows = [...document.querySelectorAll<HTMLElement>('[data-setting-row]')]
    const heading = headings()[0]
    const after = rows.filter(
      (row) =>
        heading !== undefined &&
        heading.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(after.map((row) => row.dataset.settingRow)).toEqual(['git.enabled', 'git.path'])
  })

  it('on Keyboard: every group heading, and not the page title', async () => {
    await mountScreen('keyboard')
    const groups = [...document.querySelectorAll<HTMLElement>('[data-keyboard-group-heading]')]
    expect(groups.length).toBeGreaterThanOrEqual(6)
    expect(headings()).toEqual(groups)
    for (const heading of groups) expect(heading.classList.contains('text-primary')).toBe(true)
  })

  it('leaves the page title in the text color', async () => {
    await mountScreen('appearance')
    expect(pageTitle().tagName).toBe('H1')
    expect(pageTitle().classList.contains('text-primary')).toBe(false)
  })
})

describe('ISC-463: one component draws every sub-group heading', () => {
  const sources = import.meta.glob<string>('/src/features/{settings,themes}/**/*.vue', {
    query: '?raw',
    import: 'default',
    eager: true,
  })

  it('has no h2 or h3 written out in the settings or theme features', () => {
    const files = Object.keys(sources)
    expect(files.length).toBeGreaterThan(5)
    expect(files.some((file) => file.endsWith('SubGroupHeading.vue'))).toBe(true)
    const offenders = files.filter((file) => /<h[23][\s>]/.test(sources[file] ?? ''))
    expect(offenders).toEqual([])
  })

  it('has the heading on a different level for a group inside a group, and the same color', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    const levels = new Map(
      headings().map((heading) => [heading.textContent.trim(), heading.tagName]),
    )
    expect(levels.get('Themes')).toBe('H2')
    expect(levels.get('Core')).toBe('H3')
  })
})

describe('ISC-464: the Appearance rows sit under their headings', () => {
  it('puts the two UI font rows and Zoom under Interface, the font rows under Fonts and the cards under Themes, in that order (ISC-1291)', async () => {
    await mountScreen('appearance')
    const nodes = [
      ...document.querySelectorAll<HTMLElement>('[data-sub-group-heading], [data-setting-row]'),
    ]
    const order = nodes.map((node) =>
      node.matches('[data-sub-group-heading]')
        ? `# ${node.textContent.trim()}`
        : (node.dataset.settingRow ?? ''),
    )
    expect(order).toEqual([
      '# Interface',
      'ui.fontFamily',
      'ui.fontSize',
      'ui.zoom',
      'ui.tabFileIcons',
      'ui.markdownViewSwitcher',
      'ui.menuBar',
      '# Fonts',
      'fonts.preset',
      'fonts.density',
      'fonts.heading',
      'fonts.body',
      'fonts.code',
      'fonts.size',
      'fonts.codeSize',
      'fonts.headingScale',
      '# Themes',
    ])
  })

  it('shows no heading in a search, whatever the rows are', async () => {
    await mountScreen('appearance')
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')
    if (search === null) throw new Error('no search box')
    search.value = 'font'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(document.querySelectorAll('[data-setting-row]').length).toBeGreaterThan(2)
    expect(headings()).toHaveLength(0)
  })
})

describe('ISC-466: Show colors as and Hide contrast warnings are the first rows of the Sheet', () => {
  const fileObject = (): unknown => {
    const text = host.files.read(MOCK_SETTINGS_FILE)
    return text === undefined ? undefined : parseJsonc(text)
  }
  const row = (key: string): Element | null =>
    document.querySelector(`[data-theme-sheet] [data-setting-row="${key}"]`)

  it('has no row for either on the page, and none in a search for them', async () => {
    await mountScreen('appearance', SELECT_MINE)
    expect(document.querySelector('[data-setting-row="themes.colorFormat"]')).toBeNull()
    expect(document.querySelector('[data-setting-row="themes.hideContrastWarnings"]')).toBeNull()
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')
    if (search === null) throw new Error('no search box')
    for (const words of ['contrast', 'show colors']) {
      search.value = words
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await flush()
      expect(document.querySelectorAll('[data-setting-row]'), words).toHaveLength(0)
    }
  })

  it('puts Show colors as first in the Sheet, then the switch, then Filter colors, then Core', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    const format = row('themes.colorFormat')
    const contrast = row('themes.hideContrastWarnings')
    const filter = document.querySelector('[data-theme-filter]')
    const core = document.querySelector('[data-theme-group="core"]')
    if (format === null || contrast === null || filter === null || core === null)
      throw new Error('missing')
    const before = (a: Element, b: Element): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    expect(before(format, contrast)).toBe(true)
    expect(before(contrast, filter)).toBe(true)
    expect(before(filter, core)).toBe(true)
  })

  it('is not there for a built-in theme: the Sheet does not open on one', async () => {
    await mountScreen('appearance')
    openThemeSheet()
    await flush()
    expect(document.querySelector('[data-theme-sheet]')).toBeNull()
    expect(row('themes.hideContrastWarnings')).toBeNull()
  })

  it('writes the switch to settings.json, and the default is back when it is turned back', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    const toggle = row('themes.hideContrastWarnings')?.querySelector<HTMLElement>('[role="switch"]')
    if (toggle === null || toggle === undefined) throw new Error('no switch')
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    toggle.click()
    await flush()
    expect(fileObject()).toMatchObject({ theme: 'mine', themes: { hideContrastWarnings: false } })
    toggle.click()
    await flush()
    expect(JSON.stringify(fileObject())).not.toContain('hideContrastWarnings')
  })

  const formatChoices = (): HTMLElement[] => [
    ...(row('themes.colorFormat')?.querySelectorAll<HTMLElement>(
      '[data-theme-color-format-choice]',
    ) ?? []),
  ]
  const chosenFormat = (): string | undefined =>
    formatChoices().find((one) => one.dataset.state === 'on')?.dataset.themeColorFormatChoice

  it('ISC-1277: says the choice is only how colors are shown, and switching it writes no theme file', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    const hint = row('themes.colorFormat')?.querySelector('p')?.textContent ?? ''
    expect(hint).toContain('Theme files always hold hex')
    expect(hint).not.toContain('is written this way')
    for (const value of ['rgb', 'hsl', 'oklch', 'hex'] as const) {
      formatChoices()
        .find((one) => one.dataset.themeColorFormatChoice === value)
        ?.click()
      await flush()
      expect(host.files.read(`${MOCK_THEMES_FOLDER}/mine.json`)).toBe(MINE)
    }
  })

  it('writes the format choice to settings.json', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    expect(chosenFormat()).toBe('hex')
    const oklch = formatChoices().find((one) => one.dataset.themeColorFormatChoice === 'oklch')
    if (oklch === undefined) throw new Error('no OKLCH button')
    oklch.click()
    await flush()
    expect(fileObject()).toMatchObject({ themes: { colorFormat: 'oklch' } })
    expect(chosenFormat()).toBe('oklch')
  })

  it('ISC-1268: is a toggle group of Hex, RGB, HSL and OKLCH like Comfort and Compact, and RGB and HSL are written as chosen, not as hex', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    const group = row('themes.colorFormat')?.querySelector('[data-slot="toggle-group"]')
    expect(group?.getAttribute('aria-label')).toBe('Show colors as')
    expect(row('themes.colorFormat')?.querySelector('[role="combobox"]')).toBeNull()
    expect(formatChoices().map((one) => one.textContent.trim())).toEqual([
      'Hex',
      'RGB',
      'HSL',
      'OKLCH',
    ])
    expect(chosenFormat()).toBe('hex')
    for (const value of ['rgb', 'hsl'] as const) {
      formatChoices()
        .find((one) => one.dataset.themeColorFormatChoice === value)
        ?.click()
      await flush()
      expect(settings.themes.colorFormat).toBe(value)
      expect(chosenFormat()).toBe(value)
      expect(fileObject()).toMatchObject({ themes: { colorFormat: value } })
    }
    // The chosen one pressed again stays chosen: there is always an answer.
    formatChoices()
      .find((one) => one.dataset.themeColorFormatChoice === 'hsl')
      ?.click()
    await flush()
    expect(chosenFormat()).toBe('hsl')
  })

  it('ISC-1269: draws the switch on the line of its label, at the right, and the toggle group the same way', async () => {
    await mountScreen('appearance', SELECT_MINE)
    openThemeSheet()
    await flush()
    for (const [key, control] of [
      ['themes.hideContrastWarnings', '[role="switch"]'],
      ['themes.colorFormat', '[data-slot="toggle-group"]'],
    ] as const) {
      const one = row(key)
      const line = one?.querySelector('[data-setting-inline-control]')?.parentElement
      expect(line, key).not.toBeNull()
      // The label is the line's first child, the control its last, and the description is under both.
      expect(line?.firstElementChild?.textContent.trim().length, key).toBeGreaterThan(0)
      expect(line?.lastElementChild?.querySelector(control), key).not.toBeNull()
      expect(line?.lastElementChild?.className, key).toContain('ml-auto')
      expect(one?.querySelector('p')?.parentElement?.contains(line as Node), key).toBe(true)
      expect(one?.firstElementChild?.firstElementChild, key).toBe(line)
    }
  })
})
