// @vitest-environment jsdom
/**
 * The theme Sheet (P9.3-T8, ISC-1222 to ISC-1227): the color editor slides in from the right edge
 * of the Settings tab, with the two editor options, a Filter field and the color groups; it closes
 * on Escape, its close button and Done; Preview opens the theme preview beside Settings; and it
 * follows the theme in force. The Sheet runs inside the Settings screen on the mock host, whose
 * files stand in for the themes folder.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import {
  documentOfTab,
  followerOfTab,
  openPath,
  resetDocuments,
  watchDisk,
} from '@/documents/store'
import SettingsView from '@/features/settings/SettingsView.vue'
import {
  loadSettings,
  pendingSettingChange,
  resetSettingsState,
  resolvePendingSettingChange,
  watchSettingsFile,
} from '@/features/settings/store'
import { deleteTheme } from '@/features/themes/customize'
import {
  closeThemeSheet,
  loadThemes,
  openThemeSheet,
  resetThemesState,
  settledThemes,
  themeSheetOpen,
  watchThemesFolder,
} from '@/features/themes/store'
import { resetSettings, settings } from '@/lib/settings'
import { THEME_GROUPS, THEME_TOKENS, tokensOf } from '@/lib/themeTokens'
import { THEME_TOKEN_USAGE } from '@/lib/themeTokenUsage'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_SETTINGS_FILE,
  MOCK_THEMES_FOLDER,
  type MockHost,
} from '@/platform/mock'
import { panesOf } from '@/workbench/splitTree'
import {
  openSettingsTab,
  resetWorkbench,
  themePreviewTabId,
  workbenchLayout,
} from '@/workbench/store'
import { parseJsonc } from '../helpers/jsonc'
import { tooltipApp } from '../helpers/tooltips'

Object.assign(HTMLElement.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const themeFile = (name: string): string => `${MOCK_THEMES_FOLDER}/${name}.json`

async function flush(): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let screen: { app: App; root: HTMLElement } | undefined
const stops: (() => void)[] = []

const LIGHT_ONE = '{ "name": "Zed", "base": "light", "colors": { "background": "#abcdef" } }'
const DARK_ONE = '{ "name": "alpha", "base": "dark", "colors": {} }'
const TWO = {
  [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }',
  [themeFile('Zed')]: LIGHT_ONE,
  [themeFile('alpha')]: DARK_ONE,
}

async function mountScreen(files: Record<string, string> = TWO): Promise<void> {
  host = createMockHost({ files })
  setHost(host)
  await loadSettings()
  await loadThemes()
  stops.push(await watchSettingsFile(), await watchThemesFolder())
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(SettingsView, { tabId: openSettingsTab('appearance') })
  app.mount(root)
  screen = { app, root }
  await flush()
}

beforeEach(() => {
  resetSettings()
  resetSettingsState()
  resetThemesState()
  document.documentElement.className = 'dark'
  document.documentElement.removeAttribute('style')
})

afterEach(async () => {
  await settledThemes()
  while (stops.length > 0) stops.pop()?.()
  screen?.app.unmount()
  screen?.root.remove()
  screen = undefined
  document.body.replaceChildren()
  resetDocuments()
  resetWorkbench()
  setHost(undefined)
})

const q = <T extends Element = HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector)
const sheet = (): HTMLElement => {
  const found = q('[data-theme-sheet]')
  if (found === null) throw new Error('the Sheet is not open')
  return found
}
const titleText = (): string | undefined => q('[data-theme-sheet-title]')?.textContent.trim()
const item = (id: string): HTMLElement => {
  const found = q(`[data-theme-item="${id}"]`)
  if (found === null) throw new Error(`no card for ${id}`)
  return found
}

async function press(element: Element | null | undefined): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new Error('no such button')
  element.click()
  await flush()
  await settledThemes()
  await flush()
}

/** Opens the menu of a user card and picks Edit colors. */
async function editColors(id: string): Promise<void> {
  const trigger = item(id).querySelector<HTMLElement>('[data-theme-menu]')
  if (trigger === null) throw new Error('no menu for ' + id)
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  )
  await flush()
  await press(q('[data-theme-menu-content] [data-theme-edit]'))
}

async function typeInto(input: HTMLInputElement, text: string): Promise<void> {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

const fieldOf = (token: string): HTMLInputElement => {
  const field = q<HTMLInputElement>(`[data-theme-token="${token}"] [data-theme-text]`)
  if (field === null) throw new Error(`no field for ${token}`)
  return field
}

const filterField = (): HTMLInputElement => {
  const field = q<HTMLInputElement>('[data-theme-filter]')
  if (field === null) throw new Error('no Filter colors field')
  return field
}

const groupIds = (): string[] =>
  [...document.querySelectorAll('[data-theme-group]')].map(
    (group) => group.getAttribute('data-theme-group') ?? '',
  )
const tokenNames = (): string[] =>
  [...document.querySelectorAll('[data-theme-token]')].map(
    (row) => row.getAttribute('data-theme-token') ?? '',
  )

const pressEscape = async (target: Element): Promise<void> => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await flush()
}

describe('ISC-1222: the Sheet slides in from the right edge of the Settings tab', () => {
  it('is not there until a theme is edited', async () => {
    await mountScreen()
    expect(q('[data-theme-sheet]')).toBeNull()
    expect(themeSheetOpen.value).toBe(false)
  })

  it('draws on the right, 440px wide, inside the Settings tab, with no dimming layer', async () => {
    await mountScreen()
    await editColors('alpha')
    const content = sheet()
    expect(content.dataset.side).toBe('right')
    // 27.5rem at the 16px root is 440px; the class is the width, jsdom has no layout.
    expect(content.className).toContain('data-[side=right]:w-[27.5rem]')
    expect(content.className).toContain('absolute')
    expect(content.className).not.toMatch(/(^|\s)fixed(\s|$)/)
    // Inside the tab: the Settings screen holds it, and nothing was moved to the body.
    expect(screen?.root.contains(content)).toBe(true)
    expect(screen?.root.querySelector('[data-settings-view]')?.contains(content)).toBe(true)
    expect(q('[data-slot="sheet-overlay"]')).toBeNull()
    expect(document.body.style.pointerEvents).not.toBe('none')
  })

  it('leaves the theme cards clickable: a click on a card is not swallowed by the Sheet', async () => {
    await mountScreen()
    await editColors('alpha')
    expect(titleText()).toBe('alpha')
    expect(item('Zed').closest('[inert], [aria-hidden="true"]')).toBeNull()
    await press(item('Zed').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('Zed')
    expect(themeSheetOpen.value).toBe(true)
  })
})

describe('ISC-1223: Edit colors opens the Sheet on that theme', () => {
  it('shows the name, Preview and a close button, the two options, Filter colors, the groups and Done', async () => {
    await mountScreen()
    await editColors('alpha')
    expect(settings.theme).toBe('alpha')
    expect(titleText()).toBe('alpha')
    expect(q('[data-theme-editing]')?.textContent).toContain('themes/alpha.json')
    expect(q('[data-theme-preview-open]')?.textContent.trim()).toBe('Preview')
    expect(q('[data-theme-sheet-close]')?.getAttribute('aria-label')).toBe('Close')
    expect(sheet().querySelector('[data-setting-row="themes.colorFormat"]')).not.toBeNull()
    expect(sheet().querySelector('[data-setting-row="themes.hideContrastWarnings"]')).not.toBeNull()
    expect(q('[data-theme-filter]')?.getAttribute('aria-label')).toBe('Filter colors')
    expect(groupIds()).toEqual(THEME_GROUPS.map((group) => group.id))
    expect(tokenNames()).toHaveLength(THEME_TOKENS.length)
    expect(q('[data-theme-sheet-done]')?.textContent.trim()).toBe('Done')
  })

  it('writes a changed color to the theme file as it is typed, with nothing to save', async () => {
    await mountScreen()
    await editColors('alpha')
    const field = fieldOf('background')
    await typeInto(field, '#123456')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flush()
    await settledThemes()
    const written = parseJsonc(host.files.read(themeFile('alpha')) ?? '{}') as {
      colors?: Record<string, string>
    }
    expect(written.colors?.background).toBe('#123456')
  })

  describe('with unsaved edits in the settings.json tab', () => {
    async function dirtySettingsTab(): Promise<void> {
      await watchDisk()
      const tab = await openPath(MOCK_SETTINGS_FILE)
      const follower = followerOfTab(tab)
      if (follower === undefined) throw new Error('no editor for settings.json')
      follower.dispatch({
        changes: { from: 0, to: follower.state.doc.length, insert: '{ "theme": "Zed" }\n' },
      })
      expect(documentOfTab(tab)?.dirty).toBe(true)
    }

    it('asks first: nothing is written or selected, and no Sheet opens while the question stands', async () => {
      await mountScreen()
      await dirtySettingsTab()
      await editColors('alpha')
      expect(pendingSettingChange.value).toMatchObject({ key: 'theme', value: 'alpha' })
      expect(settings.theme).toBe('Zed')
      expect(themeSheetOpen.value).toBe(false)
    })

    it('Cancel opens no Sheet and leaves the theme as it was', async () => {
      await mountScreen()
      await dirtySettingsTab()
      await editColors('alpha')
      await resolvePendingSettingChange('cancel')
      await flush()
      expect(settings.theme).toBe('Zed')
      expect(themeSheetOpen.value).toBe(false)
      expect(q('[data-theme-sheet]')).toBeNull()
    })

    it('Save writes the tab and the theme, and then the Sheet opens on it', async () => {
      await mountScreen()
      await dirtySettingsTab()
      await editColors('alpha')
      await resolvePendingSettingChange('save')
      await flush()
      await settledThemes()
      await flush()
      expect(settings.theme).toBe('alpha')
      expect(titleText()).toBe('alpha')
    })
  })

  it('has no Theme colors group, Customize or Preview button on the page itself', async () => {
    await mountScreen()
    expect(q('[data-settings-group-heading="Theme colors"]')).toBeNull()
    expect(q('[data-theme-customize]')).toBeNull()
    expect(q('[data-theme-preview-open]')).toBeNull()
  })
})

describe('ISC-1224: Escape, the close button and Done close it', () => {
  it.each([
    ['Escape in the Filter field', async () => pressEscape(filterField())],
    ['the close button', async () => press(q('[data-theme-sheet-close]'))],
    ['Done', async () => press(q('[data-theme-sheet-done]'))],
  ] as const)('%s closes it, and the theme stays in force', async (_name, close) => {
    await mountScreen()
    await editColors('alpha')
    expect(themeSheetOpen.value).toBe(true)
    await close()
    expect(themeSheetOpen.value).toBe(false)
    expect(q('[data-theme-sheet]')).toBeNull()
    expect(settings.theme).toBe('alpha')
  })

  it('hands the focus to the card of the theme that was edited, not to the page body', async () => {
    await mountScreen()
    await editColors('alpha')
    await press(q('[data-theme-sheet-done]'))
    expect(document.activeElement).toBe(item('alpha').querySelector('[data-theme-select]'))
  })

  it('opens again with an empty Filter, even after it was closed with text in it', async () => {
    await mountScreen()
    await editColors('alpha')
    await typeInto(filterField(), 'sidebar')
    await flush()
    await press(q('[data-theme-sheet-done]'))
    openThemeSheet()
    await flush()
    expect(q<HTMLInputElement>('[data-theme-filter]')?.value).toBe('')
    expect(groupIds()).toEqual(THEME_GROUPS.map((group) => group.id))
  }, 20_000)
})

describe('ISC-1271: the Filter colors field has a search icon, as the font preset filter has', () => {
  it('draws the icon at the left, inside the field, and keeps the text clear of it', async () => {
    await mountScreen()
    await editColors('alpha')
    const field = filterField()
    const icon = q('[data-theme-filter-icon]')
    expect(icon).not.toBeNull()
    expect(icon?.parentElement).toBe(field.parentElement)
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    expect(icon?.getAttribute('class')).toMatch(/pointer-events-none/)
    expect(icon?.getAttribute('class')).toMatch(/\bleft-2\.5\b/)
    expect(field.className.split(/\s+/)).toContain('pl-8')
    // The same icon, size and place as the font preset filter.
    const presets = readFileSync(
      resolve(import.meta.dirname, '../../src/features/settings/FontPresetList.vue'),
      'utf8',
    )
    for (const part of [
      'absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2',
      'pointer-events-none',
    ]) {
      expect(icon?.getAttribute('class'), part).toContain(part)
      expect(presets, part).toContain(part)
    }
  })
})

describe('ISC-1225: Filter colors', () => {
  const filterBy = async (text: string): Promise<void> => {
    await typeInto(filterField(), text)
    await flush()
  }

  it('keeps the tokens whose label or name holds the text, in any case, and hides empty groups', async () => {
    await mountScreen()
    await editColors('alpha')
    await filterBy('SIDEBAR')
    const expected = THEME_TOKENS.filter(
      (token) =>
        token.label.toLowerCase().includes('sidebar') ||
        token.name.toLowerCase().includes('sidebar'),
    ).map((token) => token.name)
    expect(expected.length).toBeGreaterThan(2)
    expect(tokenNames()).toEqual(
      THEME_GROUPS.flatMap((group) => tokensOf(group.id))
        .map((token) => token.name)
        .filter((name) => expected.includes(name)),
    )
    // Every group still shown has a token left; the groups with none are gone.
    for (const group of groupIds())
      expect(
        document.querySelectorAll(`[data-theme-group="${group}"] [data-theme-token]`).length,
      ).toBeGreaterThan(0)
    expect(groupIds().length).toBeLessThan(THEME_GROUPS.length)
  })

  it('matches a label as well as a name', async () => {
    await mountScreen()
    await editColors('alpha')
    const token = THEME_TOKENS.find((one) => one.label.toLowerCase() !== one.name.toLowerCase())
    if (token === undefined) throw new Error('every label equals its name')
    await filterBy(token.label.toUpperCase())
    expect(tokenNames()).toContain(token.name)
    await filterBy(`--${token.name}`)
    expect(tokenNames()).toContain(token.name)
  })

  it('says so when nothing matches, and shows everything again when the text is cleared', async () => {
    await mountScreen()
    await editColors('alpha')
    await filterBy('zzzzzz')
    expect(tokenNames()).toHaveLength(0)
    expect(groupIds()).toEqual([])
    expect(q('[data-theme-filter-empty]')?.textContent).toContain('No color matches')
    await filterBy('')
    expect(q('[data-theme-filter-empty]')).toBeNull()
    expect(tokenNames()).toHaveLength(THEME_TOKENS.length)
  })
})

describe('ISC-1226: Preview in the Sheet header', () => {
  const preview = (): HTMLElement | null => q('[data-theme-preview-open]')

  it('opens the theme preview in a split to the right of Settings', async () => {
    await mountScreen()
    await editColors('alpha')
    await press(preview())
    const tab = themePreviewTabId()
    expect(tab).toBeDefined()
    const panes = panesOf(workbenchLayout.value)
    expect(panes).toHaveLength(2)
    expect(panes[1]?.tabs).toEqual([tab])
  })

  it('shows the same tab on a second press, and the Sheet stays open', async () => {
    await mountScreen()
    await editColors('alpha')
    await press(preview())
    const first = themePreviewTabId()
    await press(preview())
    expect(themePreviewTabId()).toBe(first)
    expect(panesOf(workbenchLayout.value)).toHaveLength(2)
    expect(themeSheetOpen.value).toBe(true)
  })

  it('is on no page of Settings but the Sheet', async () => {
    await mountScreen()
    expect(document.querySelectorAll('[data-theme-preview-open]')).toHaveLength(0)
    await editColors('alpha')
    expect(document.querySelectorAll('[data-theme-preview-open]')).toHaveLength(1)
  })
})

describe('ISC-1227: the Sheet follows the theme in force', () => {
  it('a click on another theme of the user switches the Sheet to it', async () => {
    await mountScreen()
    await editColors('alpha')
    expect(fieldOf('background').value).not.toBe('#abcdef')
    await press(item('Zed').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('Zed')
    expect(titleText()).toBe('Zed')
    expect(fieldOf('background').value).toBe('#abcdef')
    expect(q('[data-theme-sheet]')).not.toBeNull()
  })

  it.each(['sepia', 'system'])(
    'a click on the built-in card %s applies it and closes the Sheet',
    async (id) => {
      await mountScreen()
      await editColors('alpha')
      await press(item(id).querySelector('[data-theme-select]'))
      expect(settings.theme).toBe(id)
      expect(themeSheetOpen.value).toBe(false)
      expect(q('[data-theme-sheet]')).toBeNull()
    },
  )

  it('closes when the theme in force becomes a built-in one by another way (the file)', async () => {
    await mountScreen()
    await editColors('alpha')
    host.files.write(MOCK_SETTINGS_FILE, '{ "theme": "light" }')
    await flush()
    await settledThemes()
    expect(settings.theme).toBe('light')
    expect(themeSheetOpen.value).toBe(false)
  })

  it('closes when the theme being edited is deleted, and does not wait open for the next one', async () => {
    await mountScreen()
    await editColors('alpha')
    expect(await deleteTheme('alpha')).toBe(true)
    await flush()
    await settledThemes()
    expect(themeSheetOpen.value).toBe(false)
    await press(item('Zed').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('Zed')
    expect(q('[data-theme-sheet]')).toBeNull()
  })

  it('does not open on a built-in theme, even when asked', async () => {
    await mountScreen({ [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    openThemeSheet()
    await flush()
    expect(themeSheetOpen.value).toBe(false)
    expect(q('[data-theme-sheet]')).toBeNull()
    closeThemeSheet()
  })
})

describe('ISC-1417: Markdown source token group in the Theme Sheet', () => {
  async function hover(element: Element | null | undefined): Promise<void> {
    if (!element) throw new Error('nothing to hover')
    element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    await flush()
  }

  it('shows the Markdown source group with all 11 tokens and hover usage hints when opened on a user theme', async () => {
    await mountScreen()
    await editColors('alpha')

    const sourceGroup = q('[data-theme-group="source"]')
    expect(sourceGroup).not.toBeNull()
    expect(sourceGroup?.querySelector('h3')?.textContent.trim()).toBe('Markdown source')
    const description = sourceGroup?.querySelector('[data-theme-group-description]')
    expect(description).not.toBeNull()
    expect(sourceGroup?.querySelector('h3')?.nextElementSibling).toBe(description)
    expect(description?.textContent).toContain('Source view')
    expect(description?.textContent).toContain('Live Preview')
    expect(description?.textContent).toContain('Reading view')

    const expected = tokensOf('source').map((token) => token.name)
    expect(expected).toHaveLength(11)
    const rendered = [...(sourceGroup?.querySelectorAll('[data-theme-token]') ?? [])].map(
      (row) => row.getAttribute('data-theme-token') ?? '',
    )
    expect(rendered).toEqual(expected)

    for (const token of ['source-heading', 'source-code-background', 'source-marker']) {
      const label = q(`[data-theme-token="${token}"] [data-theme-token-label]`)
      label?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }))
      await hover(label)
      const hints = [...document.body.querySelectorAll('[data-hover-hint]')].map(
        (el) => el.textContent?.trim() ?? '',
      )
      expect(
        hints.some((text) => text.includes(THEME_TOKEN_USAGE[token] ?? '')),
        token,
      ).toBe(true)
    }
  })

  it('filters the Sheet to the Markdown source group when searching for "source"', async () => {
    await mountScreen()
    await editColors('alpha')

    await typeInto(filterField(), 'source')
    await flush()
    expect(groupIds()).toEqual(['source'])
    expect(tokenNames()).toEqual(tokensOf('source').map((token) => token.name))

    await typeInto(filterField(), '--source-heading')
    await flush()
    expect(groupIds()).toEqual(['source'])
    expect(tokenNames()).toEqual(['source-heading'])
  })

  it('updates --source-heading on the root immediately when edited in the Sheet', async () => {
    await mountScreen()
    await editColors('alpha')

    const field = fieldOf('source-heading')
    await typeInto(field, '#3399ff')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flush()
    await settledThemes()

    expect(document.documentElement.style.getPropertyValue('--source-heading')).toBe('#3399ff')
    const written = parseJsonc(host.files.read(themeFile('alpha')) ?? '{}') as {
      colors?: Record<string, string>
    }
    expect(written.colors?.['source-heading']).toBe('#3399ff')
  })

  it('shows the Markdown source group description in Draft mode as well (ISC-1423)', async () => {
    await mountScreen()
    await press(item('dark').querySelector('[data-theme-copy]'))
    const sourceGroup = q('[data-theme-group="source"]')
    const heading = sourceGroup?.querySelector('h3')
    const description = sourceGroup?.querySelector('[data-theme-group-description]')
    expect(heading?.textContent.trim()).toBe('Markdown source')
    expect(description).not.toBeNull()
    expect(heading?.nextElementSibling).toBe(description)
    expect(description?.textContent).toContain('Source view')
  })
})

describe('ISC-1442: Filter colors stays intact after picking a color and closing the ColorPicker', () => {
  const swatchOf = (token: string): HTMLButtonElement => {
    const button = q<HTMLButtonElement>(`[data-theme-token="${token}"] [data-theme-picker]`)
    if (button === null) throw new Error(`no swatch button for ${token}`)
    return button
  }

  const pickerPanel = (): HTMLElement => {
    const panel = q<HTMLElement>('[data-theme-picker-content]')
    if (panel === null) throw new Error('the color picker popover is not open')
    return panel
  }

  async function openPicker(token: string): Promise<void> {
    swatchOf(token).click()
    await flush()
    pickerPanel()
  }

  async function pickNewHue(): Promise<void> {
    const thumb = pickerPanel().querySelector<HTMLElement>('[data-picker-hue] [role="slider"]')
    if (thumb === null) throw new Error('no hue slider thumb')
    thumb.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    )
    await flush()
  }

  async function closePickerBy(how: 'escape' | 'swatch' | 'outside', token: string): Promise<void> {
    if (how === 'escape') {
      await pressEscape(document.activeElement ?? document.body)
    } else if (how === 'swatch') {
      swatchOf(token).click()
      await flush()
    } else {
      const target = q('[data-theme-sheet-title]') ?? document.body
      target.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
      )
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
      await flush()
    }
    await settledThemes()
    await flush()
  }

  it.each(['escape', 'swatch', 'outside'] as const)(
    'edit mode: keeps filter and filtered tokens after picking a color and closing via %s',
    async (how) => {
      await mountScreen()
      await editColors('alpha')
      await typeInto(filterField(), 'source-heading')
      await flush()
      expect(tokenNames()).toEqual(['source-heading'])
      const before = fieldOf('source-heading').value

      await openPicker('source-heading')
      await pickNewHue()
      await closePickerBy(how, 'source-heading')

      expect(q('[data-theme-picker-content]')).toBeNull()
      expect(q('[data-theme-sheet]')).not.toBeNull()
      expect(filterField().value).toBe('source-heading')
      expect(tokenNames()).toEqual(['source-heading'])
      expect(fieldOf('source-heading').value).not.toBe(before)
      const written = parseJsonc(host.files.read(themeFile('alpha')) ?? '{}') as {
        colors?: Record<string, string>
      }
      expect(written.colors?.['source-heading']).toBe(fieldOf('source-heading').value)
    },
  )

  it.each(['escape', 'swatch', 'outside'] as const)(
    'draft mode: keeps filter and filtered tokens after picking a color and closing via %s',
    async (how) => {
      await mountScreen()
      await press(item('dark').querySelector('[data-theme-copy]'))
      await typeInto(filterField(), 'source-heading')
      await flush()
      expect(tokenNames()).toEqual(['source-heading'])
      const before = fieldOf('source-heading').value

      await openPicker('source-heading')
      await pickNewHue()
      await closePickerBy(how, 'source-heading')

      expect(q('[data-theme-picker-content]')).toBeNull()
      expect(q('[data-theme-sheet]')).not.toBeNull()
      expect(filterField().value).toBe('source-heading')
      expect(tokenNames()).toEqual(['source-heading'])
      expect(fieldOf('source-heading').value).not.toBe(before)
    },
  )

  it('still clears the filter when switching from edit mode to draft mode', async () => {
    await mountScreen()
    await editColors('alpha')
    await typeInto(filterField(), 'source-heading')
    await flush()
    expect(tokenNames()).toEqual(['source-heading'])

    await press(item('dark').querySelector('[data-theme-copy]'))
    expect(filterField().value).toBe('')
    expect(tokenNames()).toHaveLength(THEME_TOKENS.length)
  })
})
