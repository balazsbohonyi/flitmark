// @vitest-environment jsdom
/**
 * Duplicate and New theme as drafts in the theme Sheet (P9.3-T9, ISC-1230 to ISC-1234; P9.3-T13,
 * ISC-1252: Preview leaves the Sheet and the draft open): the Sheet
 * opens with the form above the colors, the colors show on the app while the draft is open,
 * nothing is written until Create theme, and every way out but Create puts the theme in force
 * back. "Nothing written" is read from a snapshot of every file the host holds; "put back" from
 * the root element's palette, dark class and inline style before and after.
 */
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
import {
  loadThemes,
  resetThemesState,
  settledThemes,
  themeDraft,
  themeSheetOpen,
  watchThemesFolder,
} from '@/features/themes/store'
import { resetSettings, settings } from '@/lib/settings'
import { REQUIRED_TOKEN_NAMES, THEME_TOKENS } from '@/lib/themeTokens'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_SETTINGS_FILE,
  MOCK_THEMES_FOLDER,
  type MockHost,
} from '@/platform/mock'
import {
  closeTabById,
  openSettingsTab,
  openTabFor,
  openThemePreviewTab,
  resetWorkbench,
  settingsTabId,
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
  [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }',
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
  document.documentElement.removeAttribute('data-theme')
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
const item = (id: string): HTMLElement => {
  const found = q(`[data-theme-item="${id}"]`)
  if (found === null) throw new Error(`no card for ${id}`)
  return found
}
const sheetMode = (): string | undefined => q('[data-theme-sheet]')?.dataset.themeSheetMode
const titleText = (): string | undefined => q('[data-theme-sheet-title]')?.textContent.trim()
const nameField = (): HTMLInputElement => {
  const field = q<HTMLInputElement>('[data-theme-new-name]')
  if (field === null) throw new Error('no Name field')
  return field
}
const errorText = (): string | undefined => q('[data-theme-new-error]')?.textContent.trim()

async function press(element: Element | null | undefined): Promise<void> {
  if (!(element instanceof HTMLElement)) throw new Error('no such button')
  element.click()
  await flush()
  await settledThemes()
  await flush()
}

/** Opens the Start from select of the form and picks an option, as a click does. */
async function chooseStartFrom(value: string): Promise<void> {
  const trigger = q<HTMLElement>('[data-theme-new-from]')
  if (trigger === null) throw new Error('no Start from select')
  trigger.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
  )
  trigger.click()
  await flush()
  const option = document.querySelector<HTMLElement>(`[data-theme-new-from-option="${value}"]`)
  if (option === null) throw new Error(`no Start from option ${value}`)
  option.dispatchEvent(
    new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' }),
  )
  await flush()
  await settledThemes()
  await flush()
}

async function typeInto(input: HTMLInputElement, text: string): Promise<void> {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

async function typeColor(token: string, text: string): Promise<void> {
  const field = q<HTMLInputElement>(`[data-theme-token="${token}"] [data-theme-text]`)
  if (field === null) throw new Error(`no field for ${token}`)
  await typeInto(field, text)
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flush()
}

async function pressKey(target: Element, key: string): Promise<void> {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await flush()
}

async function openUserMenu(id: string): Promise<void> {
  const trigger = item(id).querySelector<HTMLElement>('[data-theme-menu]')
  if (trigger === null) throw new Error('no menu for ' + id)
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  )
  await flush()
}

/** Every file the host holds, by path, with its text: what "nothing was written" is compared on. */
const filesNow = (): Record<string, string | undefined> =>
  Object.fromEntries(host.files.paths().map((path) => [path, host.files.read(path)]))

/** What the page shows of the theme in force: palette, darkness and every inline property. */
const rootNow = (): { theme: string | undefined; dark: boolean; css: string } => ({
  theme: document.documentElement.dataset.theme,
  dark: document.documentElement.classList.contains('dark'),
  css: document.documentElement.style.cssText,
})
const rootColor = (token: string): string =>
  document.documentElement.style.getPropertyValue(`--${token}`)

const startNew = (): Promise<void> => press(q('[data-theme-new]'))
const startCopyOf = (id: string): Promise<void> =>
  item(id).querySelector('[data-theme-copy]') !== null
    ? press(item(id).querySelector('[data-theme-copy]'))
    : openUserMenu(id).then(() => press(q('[data-theme-menu-content] [data-theme-duplicate]')))

describe('ISC-1230: Duplicate opens the Sheet as a draft', () => {
  it.each([
    ['light', 'Duplicate Light', 'Light copy'],
    ['sepia', 'Duplicate Sepia', 'Sepia copy'],
    ['system', 'Duplicate System', 'System copy'],
  ])(
    'the copy icon of the %s card: heading, name "%s", the form above the colors',
    async (id, heading, name) => {
      await mountScreen()
      const before = filesNow()
      await startCopyOf(id)
      expect(sheetMode()).toBe('draft')
      expect(titleText()).toBe(heading)
      expect(nameField().value).toBe(name)
      expect(q('[data-theme-new-form]')?.dataset.themeFormKind).toBe('copy')
      expect(q('[data-theme-copy-of]')?.textContent).toContain('A copy of')
      const form = q('[data-theme-new-form]')
      const core = q('[data-theme-group="core"]')
      expect(form?.compareDocumentPosition(core as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
      expect(filesNow()).toEqual(before)
      expect(settings.theme).toBe('dark')
    },
  )

  it('Duplicate in the menu of a user card: "<name> copy", nothing written, the theme not changed', async () => {
    await mountScreen()
    const before = filesNow()
    await startCopyOf('alpha')
    expect(sheetMode()).toBe('draft')
    expect(titleText()).toBe('Duplicate alpha')
    expect(nameField().value).toBe('alpha copy')
    expect(filesNow()).toEqual(before)
    expect(settings.theme).toBe('dark')
    expect(themeDraft.value?.kind).toBe('copy')
  })

  it('the Name field has the focus with its text selected, ready to type over', async () => {
    await mountScreen()
    await startCopyOf('light')
    expect(document.activeElement).toBe(nameField())
    expect(nameField().selectionStart).toBe(0)
    expect(nameField().selectionEnd).toBe(nameField().value.length)
  })

  it('has no inline form on the page any more: the form is inside the Sheet', async () => {
    await mountScreen()
    await startCopyOf('light')
    const forms = document.querySelectorAll('[data-theme-new-form]')
    expect(forms).toHaveLength(1)
    expect(forms[0]?.closest('[data-theme-sheet]')).not.toBeNull()
    expect(q('[data-theme-list] [data-theme-new-form]')).toBeNull()
  })
})

describe('ISC-1231 and ISC-1305: New theme opens the Sheet as a draft', () => {
  it('sits above the cards, in the Themes heading row, and opens the form with Name and Start from above the colors', async () => {
    await mountScreen()
    const button = q('[data-theme-new]')
    const grid = q('[data-theme-grid]')
    expect(button?.compareDocumentPosition(grid as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(button?.closest('[data-theme-header]')).not.toBeNull()
    const before = filesNow()
    await startNew()
    expect(sheetMode()).toBe('draft')
    expect(titleText()).toBe('New theme')
    expect(q('[data-theme-new-form]')?.dataset.themeFormKind).toBe('new')
    expect(nameField().value).toBe('')
    expect(q('[data-theme-copy-of]')).toBeNull()
    expect(q('[data-theme-new-from]')?.textContent.trim()).toBe('The theme in use')
    expect(themeDraft.value?.from).toBe('current')
    const form = q('[data-theme-new-form]')
    expect(form?.compareDocumentPosition(q('[data-theme-group="core"]') as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    expect(filesNow()).toEqual(before)
  })

  it('has Start from as a Select like the one of New preset, the theme in use first, then every theme by name (ISC-1267, ISC-1305)', async () => {
    await mountScreen()
    await startNew()
    const trigger = q('[data-theme-new-from]')
    expect(trigger?.getAttribute('role')).toBe('combobox')
    expect(trigger?.getAttribute('aria-label')).toBe('Start from')
    expect(q('[data-theme-new-form] [data-choice-group]')).toBeNull()
    // The label is the line's first child, the select its last: one line, Name above it the same way.
    const line = trigger?.parentElement
    expect(line?.firstElementChild?.textContent.trim()).toBe('Start from')
    expect(line?.lastElementChild).toBe(trigger)
    const nameLabel = q('[data-theme-new-form] label')?.firstElementChild
    expect(nameLabel?.className).toContain('w-20')
    expect(line?.firstElementChild?.className).toContain('w-20')
    // The theme in use first, then every theme by name: built-in, System and the user's.
    trigger?.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }),
    )
    trigger?.click()
    await flush()
    expect(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((one) =>
        one.textContent.trim(),
      ),
    ).toEqual([
      'The theme in use',
      'alpha',
      'Dark',
      'Fjord',
      'Light',
      'Monochrome',
      'Moss',
      'Onyx',
      'Sepia',
      'System',
      'Zed',
    ])
  })

  it('starts from the colors of the theme in use, not from Dark (ISC-1305)', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }' })
    await startNew()
    expect(themeDraft.value?.from).toBe('current')
    expect(themeDraft.value?.palette).toBe('light')
    expect(themeDraft.value?.colors.get('background')).toBe('#abcdef')
    expect(rootColor('background')).toBe('#abcdef')
    expect(q('[data-theme-new-from]')?.textContent.trim()).toBe('The theme in use')
  })

  it('starts from a theme of the user, from System, and a user theme named "current" is not the theme in use (ISC-1306 and ISC-1307)', async () => {
    await mountScreen({ ...TWO, [themeFile('current')]: DARK_ONE.replace('alpha', 'current') })
    await startNew()
    await chooseStartFrom('user:Zed')
    expect(themeDraft.value?.from).toBe('user:Zed')
    expect(themeDraft.value?.palette).toBe('light')
    expect(themeDraft.value?.colors.get('background')).toBe('#abcdef')
    await chooseStartFrom('system')
    expect(themeDraft.value?.from).toBe('system')
    expect(q('[data-theme-new-from]')?.textContent.trim()).toBe('System')
    await chooseStartFrom('user:current')
    expect(themeDraft.value?.from).toBe('user:current')
    expect(q('[data-theme-new-from]')?.textContent.trim()).toBe('current')
    expect(themeDraft.value?.from).not.toBe('current')
  })

  it('shows every token of the palette it starts from, and another Start from replaces them', async () => {
    await mountScreen()
    await startNew()
    expect(document.querySelectorAll('[data-theme-token]')).toHaveLength(THEME_TOKENS.length)
    expect(rootNow().theme).toBe('dark')
    await chooseStartFrom('sepia')
    expect(rootNow().theme).toBe('sepia')
    expect(q('[data-theme-new-from]')?.textContent.trim()).toBe('Sepia')
    expect(themeDraft.value?.palette).toBe('sepia')
    expect(settings.theme).toBe('dark')
  })

  it('"The theme in use" starts from the colors the theme in force shows', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }' })
    await startNew()
    await chooseStartFrom('current')
    expect(themeDraft.value?.palette).toBe('light')
    expect(themeDraft.value?.colors.get('background')).toBe('#abcdef')
    expect(rootColor('background')).toBe('#abcdef')
  })
})

describe('ISC-1232: a draft shows on the app, and every way out but Create puts the theme back', () => {
  it('shows a typed color and the palette on the root while the draft is open, with the setting untouched', async () => {
    await mountScreen()
    await startCopyOf('light')
    expect(rootNow().theme).toBe('light')
    expect(rootNow().dark).toBe(false)
    await typeColor('background', '#123456')
    expect(rootColor('background')).toBe('#123456')
    expect(themeDraft.value?.colors.get('background')).toBe('#123456')
    expect(settings.theme).toBe('dark')
  })

  it('keeps the draft on the page through a rebuild of the themes (a file change, a settings change)', async () => {
    await mountScreen()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    host.files.write(themeFile('late'), '{ "name": "late", "base": "dark", "colors": {} }')
    await flush()
    await settledThemes()
    expect(rootColor('background')).toBe('#123456')
    expect(rootNow().theme).toBe('light')
  })

  it.each([
    ['Cancel', async () => press(q('[data-theme-new-cancel]'))],
    ['Escape in the Name field', async () => pressKey(nameField(), 'Escape')],
    ['the close button', async () => press(q('[data-theme-sheet-close]'))],
  ] as const)('%s writes nothing and puts back the theme that was active', async (_name, leave) => {
    await mountScreen()
    const files = filesNow()
    const page = rootNow()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    await typeInto(nameField(), 'Half typed')
    expect(rootNow()).not.toEqual(page)
    await leave()
    expect(themeDraft.value).toBeNull()
    expect(q('[data-theme-sheet]')).toBeNull()
    expect(filesNow()).toEqual(files)
    expect(rootNow()).toEqual(page)
    expect(settings.theme).toBe('dark')
  })

  it('puts back a built-in palette and an edited user theme alike', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }' })
    const page = rootNow()
    expect(rootColor('background')).toBe('#abcdef')
    await startNew()
    await chooseStartFrom('onyx')
    expect(rootNow().theme).toBe('onyx')
    await press(q('[data-theme-new-cancel]'))
    expect(rootNow()).toEqual(page)
    expect(rootColor('background')).toBe('#abcdef')
  })

  it('a draft that starts while a theme is being edited returns to that edit when it ends', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "alpha" }' })
    openThemeSheetFor()
    await flush()
    expect(sheetMode()).toBe('edit')
    await startCopyOf('light')
    expect(sheetMode()).toBe('draft')
    await press(q('[data-theme-new-cancel]'))
    expect(sheetMode()).toBe('edit')
    expect(titleText()).toBe('alpha')
  })

  it('a color waiting to be written in the theme being edited is written before the draft starts', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "alpha" }' })
    openThemeSheetFor()
    await flush()
    const field = q<HTMLInputElement>('[data-theme-token="background"] [data-theme-text]')
    if (field === null) throw new Error('no field')
    await typeInto(field, '#0a0b0c')
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await startCopyOf('light')
    await settledThemes()
    const written = parseJsonc(host.files.read(themeFile('alpha')) ?? '{}') as {
      colors?: Record<string, string>
    }
    expect(written.colors?.background).toBe('#0a0b0c')
  })

  it('closing the Settings tab with a draft open drops it and puts the theme back', async () => {
    await mountScreen()
    const files = filesNow()
    const page = rootNow()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    // As the tab strip does it: the layout drops the tab, then the screen unmounts.
    const tab = settingsTabId()
    if (tab === undefined) throw new Error('no Settings tab')
    closeTabById(tab)
    screen?.app.unmount()
    screen?.root.remove()
    screen = undefined
    expect(themeDraft.value).toBeNull()
    expect(rootNow()).toEqual(page)
    expect(filesNow()).toEqual(files)
  })

  it('showing another tab in the pane of the Settings tab drops the draft too', async () => {
    await mountScreen()
    const page = rootNow()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    // A tab that opens in the pane becomes the one it shows; the Settings screen goes.
    openTabFor({ kind: 'themePreview' })
    screen?.app.unmount()
    screen?.root.remove()
    screen = undefined
    expect(themeDraft.value).toBeNull()
    expect(rootNow()).toEqual(page)
  })

  it('a change of the theme from outside leaves the draft on the page; Cancel shows what is in force then', async () => {
    await mountScreen()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    host.files.write(MOCK_SETTINGS_FILE, '{ "theme": "sepia" }')
    await flush()
    await settledThemes()
    expect(settings.theme).toBe('sepia')
    expect(rootColor('background')).toBe('#123456')
    expect(rootNow().theme).toBe('light')
    await press(q('[data-theme-new-cancel]'))
    expect(rootNow().theme).toBe('sepia')
    expect(rootColor('background')).toBe('')
  })
})

/** Opens the Sheet on the theme in force, as Edit colors does after it has selected it. */
function openThemeSheetFor(): void {
  themeSheetOpen.value = true
}

/** The Settings screen built anew in the same tab, as opening the Theme preview does to it. */
async function rebuildScreen(): Promise<void> {
  screen?.app.unmount()
  screen?.root.remove()
  const tab = settingsTabId()
  if (tab === undefined) throw new Error('no Settings tab')
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(SettingsView, { tabId: tab })
  app.mount(root)
  screen = { app, root }
  await flush()
}

describe('ISC-1252: Preview leaves the Sheet and the draft open', () => {
  it('opens the Theme preview in a pane of its own and the draft, typed Name and colors are still there after the screen is built anew', async () => {
    await mountScreen()
    await startCopyOf('light')
    await typeInto(nameField(), 'Keep me')
    await typeColor('background', '#123456')
    const settingsTab = settingsTabId()
    await press(q('[data-theme-preview-open]'))
    // The Preview opened a tab beside the Settings tab, and the Settings tab is still the one shown.
    expect(openThemePreviewTab()).not.toBe(settingsTab)
    await rebuildScreen()
    expect(sheetMode()).toBe('draft')
    expect(nameField().value).toBe('Keep me')
    expect(themeDraft.value?.name).toBe('Keep me')
    expect(rootColor('background')).toBe('#123456')
    expect(q('[data-theme-list]')?.hasAttribute('inert')).toBe(true)
    // And the draft can still be finished.
    await press(q('[data-theme-new-create]'))
    expect(host.files.read(themeFile('Keep me'))).toBeDefined()
    expect(themeDraft.value).toBeNull()
  }, 20_000)

  it('keeps the Sheet open on a theme being edited', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }' })
    openThemeSheetFor()
    await flush()
    expect(sheetMode()).toBe('edit')
    await press(q('[data-theme-preview-open]'))
    await rebuildScreen()
    expect(themeSheetOpen.value).toBe(true)
    expect(sheetMode()).toBe('edit')
    expect(titleText()).toBe('Zed')
  })
})

describe('ISC-1233: Create theme', () => {
  it('writes every color, selects the theme and turns the Sheet into an editor for it', async () => {
    await mountScreen()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    await typeInto(nameField(), 'Fresh')
    await press(q('[data-theme-new-create]'))
    const written = parseJsonc(host.files.read(themeFile('Fresh')) ?? '{}') as {
      name?: string
      base?: string
      colors?: Record<string, string>
    }
    expect(written.name).toBe('Fresh')
    expect(written.base).toBe('light')
    expect(Object.keys(written.colors ?? {})).toHaveLength(REQUIRED_TOKEN_NAMES.size)
    expect(written.colors?.background).toBe('#123456')
    expect(settings.theme).toBe('Fresh')
    expect(themeDraft.value).toBeNull()
    expect(sheetMode()).toBe('edit')
    expect(titleText()).toBe('Fresh')
    expect(rootColor('background')).toBe('#123456')
    expect(item('Fresh').dataset.themeInUse).toBe('true')
  })

  it('a new theme is written from its palette with the colors the draft holds', async () => {
    await mountScreen()
    await startNew()
    await chooseStartFrom('sepia')
    await typeInto(nameField(), 'Birch')
    await press(q('[data-theme-new-create]'))
    const text = host.files.read(themeFile('Birch')) ?? ''
    expect(text).toContain('"base": "sepia"')
    expect(settings.theme).toBe('Birch')
    expect(sheetMode()).toBe('edit')
  })

  it.each([
    ['', 'Name the theme'],
    ['   ', 'Name the theme'],
    ['sepia', 'built-in'],
    ['ZED', 'exists'],
  ])('refuses %j inline and writes nothing, the draft staying open', async (name, why) => {
    await mountScreen()
    await startCopyOf('light')
    await typeColor('background', '#123456')
    const files = filesNow()
    await typeInto(nameField(), name)
    await press(q('[data-theme-new-create]'))
    expect(errorText()).toContain(why)
    expect(filesNow()).toEqual(files)
    expect(settings.theme).toBe('dark')
    expect(sheetMode()).toBe('draft')
    expect(rootColor('background')).toBe('#123456')
    // Typing again takes the message away.
    await typeInto(nameField(), 'Fine')
    expect(errorText()).toBeUndefined()
  })

  it('Enter in the Name field creates, too', async () => {
    await mountScreen()
    await startNew()
    await typeInto(nameField(), 'Entered')
    await pressKey(nameField(), 'Enter')
    await settledThemes()
    await flush()
    expect(host.files.read(themeFile('Entered'))).toBeDefined()
    expect(settings.theme).toBe('Entered')
  })

  describe('with unsaved edits in the settings.json tab', () => {
    async function dirtySettingsTab(): Promise<void> {
      await watchDisk()
      const tab = await openPath(MOCK_SETTINGS_FILE)
      const follower = followerOfTab(tab)
      if (follower === undefined) throw new Error('no editor for settings.json')
      follower.dispatch({
        changes: { from: 0, to: follower.state.doc.length, insert: '{ "theme": "dark" }\n' },
      })
      expect(documentOfTab(tab)?.dirty).toBe(true)
    }

    it('writes the theme file, asks before selecting it, and opens the Sheet on it after Save', async () => {
      await mountScreen()
      await dirtySettingsTab()
      await startCopyOf('light')
      await typeInto(nameField(), 'Held')
      await press(q('[data-theme-new-create]'))
      expect(host.files.read(themeFile('Held'))).toBeDefined()
      expect(pendingSettingChange.value).toMatchObject({ key: 'theme', value: 'Held' })
      expect(settings.theme).toBe('dark')
      expect(themeDraft.value).toBeNull()
      expect(rootNow().theme).toBe('dark')
      await resolvePendingSettingChange('save')
      await flush()
      await settledThemes()
      await flush()
      expect(settings.theme).toBe('Held')
      expect(sheetMode()).toBe('edit')
      expect(titleText()).toBe('Held')
    })

    it('keeps the file but not the theme when the question is answered Cancel, and opens no Sheet', async () => {
      await mountScreen()
      await dirtySettingsTab()
      await startCopyOf('light')
      await typeInto(nameField(), 'Declined')
      await press(q('[data-theme-new-create]'))
      expect(pendingSettingChange.value).toMatchObject({ key: 'theme', value: 'Declined' })
      await resolvePendingSettingChange('cancel')
      await flush()
      await settledThemes()
      expect(host.files.read(themeFile('Declined'))).toBeDefined()
      expect(settings.theme).toBe('dark')
      expect(themeDraft.value).toBeNull()
      expect(q('[data-theme-sheet]')).toBeNull()
      expect(rootNow().theme).toBe('dark')
    })
  })
})

describe('ISC-1234: cards do nothing while a draft is open', () => {
  it('marks the cards inert only while a draft is open, and not otherwise', async () => {
    await mountScreen()
    expect(q('[data-theme-list]')?.hasAttribute('inert')).toBe(false)
    // New theme is in the heading row, outside the section that goes inert, so it is disabled itself.
    expect(q<HTMLButtonElement>('[data-theme-new]')?.disabled).toBe(false)
    await startNew()
    expect(q('[data-theme-list]')?.hasAttribute('inert')).toBe(true)
    expect(q<HTMLButtonElement>('[data-theme-new]')?.disabled).toBe(true)
    await press(q('[data-theme-new-cancel]'))
    expect(q('[data-theme-list]')?.hasAttribute('inert')).toBe(false)
    expect(q<HTMLButtonElement>('[data-theme-new]')?.disabled).toBe(false)
  })

  it('a click on a picture, a name, the copy icon and New theme changes nothing', async () => {
    await mountScreen()
    await startNew()
    await typeColor('background', '#123456')
    const files = filesNow()
    const page = rootNow()
    const draft = themeDraft.value
    await press(item('Zed').querySelector('[data-theme-select]'))
    await press(item('sepia').querySelector('[data-theme-select]'))
    await press(item('alpha').querySelector('[data-theme-name]'))
    await press(item('light').querySelector('[data-theme-copy]'))
    await press(q('[data-theme-new]'))
    expect(settings.theme).toBe('dark')
    expect(filesNow()).toEqual(files)
    expect(rootNow()).toEqual(page)
    expect(themeDraft.value).toBe(draft)
    expect(sheetMode()).toBe('draft')
  })

  it('the menu of a user card (Edit colors, Duplicate) does nothing either: jsdom ignores inert, so the code refuses', async () => {
    await mountScreen()
    await startNew()
    await typeColor('background', '#123456')
    const files = filesNow()
    const page = rootNow()
    const draft = themeDraft.value
    await openUserMenu('alpha')
    await press(q('[data-theme-menu-content] [data-theme-edit]'))
    await openUserMenu('alpha')
    await press(q('[data-theme-menu-content] [data-theme-duplicate]'))
    expect(settings.theme).toBe('dark')
    expect(filesNow()).toEqual(files)
    expect(rootNow()).toEqual(page)
    expect(themeDraft.value).toBe(draft)
    expect(sheetMode()).toBe('draft')
  })

  it('works again once the draft is cancelled', async () => {
    await mountScreen()
    await startNew()
    await press(q('[data-theme-new-cancel]'))
    await press(item('sepia').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('sepia')
  })
})
