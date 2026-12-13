// @vitest-environment jsdom
/**
 * The theme cards on the Appearance page (P8-T6, P9.3-T7): one card for every theme (ISC-478, 1215 to
 * 1219), New theme
 * and Duplicate (ISC-474, 475), inline Rename (ISC-476), Delete with its question (ISC-477), the
 * color Sheet opening (ISC-481) and a built-in theme left alone (ISC-482).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import SettingsView from '@/features/settings/SettingsView.vue'
import { loadSettings, resetSettingsState, watchSettingsFile } from '@/features/settings/store'
import {
  loadThemes,
  resetThemesState,
  settledThemes,
  themeSheetOpen,
  watchThemesFolder,
} from '@/features/themes/store'
import { resetSettings, settings } from '@/lib/settings'
import { effectiveTokens } from '@/lib/themes'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_SETTINGS_FILE,
  MOCK_THEMES_FOLDER,
  type MockHost,
  type MockHostOptions,
} from '@/platform/mock'
import { openSettingsTab, resetWorkbench } from '@/workbench/store'
import { toasts } from '../helpers/toasts'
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

async function mountScreen(
  files: Record<string, string> = {},
  options: MockHostOptions = {},
): Promise<void> {
  host = createMockHost({ files, ...options })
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
  resetWorkbench()
  setHost(undefined)
})

const item = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-theme-item="${id}"]`)
  if (found === null) throw new Error(`no row for ${id}`)
  return found
}
const ids = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[data-theme-item]')].map(
    (row) => row.dataset.themeItem ?? '',
  )
const button = (id: string, kind: string): HTMLElement | null =>
  item(id).querySelector<HTMLElement>(`[data-theme-${kind}]`)

/** Opens the ellipsis menu of a row and returns what is in it (the menu is drawn in the body). */
async function openMenu(id: string): Promise<HTMLElement[]> {
  const trigger = item(id).querySelector<HTMLElement>('[data-theme-menu]')
  if (trigger === null) throw new Error('no menu for ' + id)
  trigger.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  )
  await flush()
  return [...document.querySelectorAll<HTMLElement>('[data-theme-menu-content] [role="menuitem"]')]
}

async function closeMenu(): Promise<void> {
  document
    .querySelector('[data-theme-menu-content]')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await flush()
}
const menuLabels = async (id: string): Promise<string[]> =>
  (await openMenu(id)).map((one) => one.textContent.trim())

/** Opens the menu of a row and picks the item of that kind. */
async function pressMenu(id: string, kind: string): Promise<void> {
  await openMenu(id)
  await press(document.querySelector<HTMLElement>(`[data-theme-menu-content] [data-theme-${kind}]`))
}

async function press(element: HTMLElement | null): Promise<void> {
  if (element === null) throw new Error('no such button')
  element.click()
  await flush()
  await settledThemes()
  await flush()
}

/** Opens the Start from select of the form and picks an option, as a click does. */
async function chooseStartFrom(value: string): Promise<void> {
  const trigger = document.querySelector<HTMLElement>('[data-theme-new-from]')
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

const parsedName = (stem: string): string | undefined =>
  /"name":\s*"([^"]*)"/.exec(host.files.read(themeFile(stem)) ?? '')?.[1]

const themeStems = (): string[] =>
  host.files
    .paths()
    .filter((path) => path.startsWith(`${MOCK_THEMES_FOLDER}/`))
    .map((path) => path.slice(MOCK_THEMES_FOLDER.length + 1, -'.json'.length))
    .sort()

const card = (id: string): HTMLElement => item(id)

/** A color as the DOM reads it back, so a token and a painted style compare equal in any format. */
function asStyle(value: string | undefined): string {
  const probe = document.createElement('div')
  probe.style.backgroundColor = value ?? ''
  return probe.style.backgroundColor
}
const paintOf = (el: Element | null | undefined): string =>
  (el as HTMLElement | null)?.style.backgroundColor ?? ''

describe('ISC-478 and ISC-1215: a card for every theme', () => {
  it('shows System first, then Dark, Light, Onyx, Monochrome, Sepia, Fjord and Moss (ISC-1282), then the user themes A to Z with case ignored', async () => {
    await mountScreen(TWO)
    expect(ids()).toEqual([
      'system',
      'dark',
      'light',
      'onyx',
      'monochrome',
      'sepia',
      'fjord',
      'moss',
      'alpha',
      'Zed',
    ])
    expect(document.querySelector('[data-settings-themes-heading]')?.textContent.trim()).toBe(
      'Themes',
    )
  })

  it('orders user themes by their names, not by their file names', async () => {
    await mountScreen({
      [themeFile('a1')]: '{ "name": "Zebra", "colors": {} }',
      [themeFile('b2')]: '{ "name": "apple", "colors": {} }',
      [themeFile('c3')]: '{ "colors": {} }',
    })
    expect(ids().slice(8)).toEqual(['b2', 'c3', 'a1'])
  })

  it('is a wrapping grid of cards at most 20rem wide with room for the outline, and no select, table or "In use"', async () => {
    await mountScreen(TWO)
    const grid = document.querySelector<HTMLElement>('[data-theme-grid]')
    // A card is 20rem wide at most (about 30% under the 463px a full pane gave before): every column
    // track is `minmax(0,20rem)`, and how many there are is the test of ISC-1263 below.
    expect(grid?.className).toMatch(/(?:^|\s)grid-cols-\[minmax\(0,20rem\)\](?:\s|$)/)
    // The outline sits 4px off its card and is 2px thick: the gaps (3rem since T16) and the grid's own
    // padding (0.5rem) are both wider than that, so nothing around it clips or touches it.
    expect(grid?.className).toContain('gap-12')
    expect(grid?.className).toContain('p-2')
    expect(grid?.closest('[data-theme-list]')?.className).toContain('@container')
    expect(grid?.children).toHaveLength(10)
    // The Theme row, its select, the list as a table of rows and the green label are all gone.
    expect(document.querySelector('[data-setting-row="theme"]')).toBeNull()
    expect(document.querySelector('[data-theme-list] [role="combobox"]')).toBeNull()
    expect(document.querySelector('[data-theme-list] ul, [data-theme-list] table')).toBeNull()
    expect(document.querySelector('[data-theme-list]')?.textContent).not.toContain('In use')
    expect(document.querySelector('[data-theme-in-use-mark]')).toBeNull()
    expect(document.querySelector('[data-settings-group-heading="Theme"]')).toBeNull()
  })

  it('lists a file that cannot be read, with the reason, no way to pick it and only a Delete in its menu', async () => {
    await mountScreen({ [themeFile('Broken')]: '{ "colors": ' })
    expect(item('Broken').textContent).toContain('valid JSON')
    expect(item('Broken').querySelector('[data-theme-select]')).toBeNull()
    expect(item('Broken').querySelector('[data-theme-art]')).toBeNull()
    expect(await menuLabels('Broken')).toEqual(['Delete'])
  })
})

describe('ISC-1216: a card draws a small app and holds no text', () => {
  /** The bars the picture is made of, and the token each is painted with. */
  const PAINTS = [
    ['titlebar', 'titlebar'],
    ['sidebar', 'sidebar'],
    ['sidebar-selected', 'sidebar-accent'],
    ['tabstrip', 'tabstrip'],
    ['tab-active', 'tab-active'],
    ['tab-dirty', 'primary'],
    ['heading', 'syntax-heading'],
    ['code', 'syntax-code-background'],
    ['accent', 'primary'],
    ['statusbar', 'statusbar'],
  ] as const

  it.each(['dark', 'light', 'onyx', 'monochrome', 'sepia', 'fjord', 'moss'] as const)(
    "draws %s in that theme's own tokens",
    async (id) => {
      await mountScreen(TWO)
      const art = card(id).querySelector<HTMLElement>('[data-theme-art]')
      expect(art).not.toBeNull()
      const tokens = effectiveTokens({ palette: id, overrides: new Map() })
      expect(paintOf(art)).toBe(asStyle(tokens.get('background')))
      for (const [part, token] of PAINTS) {
        const bar = art?.querySelector(`[data-art="${part}"]`)
        expect(bar, `${id} ${part}`).not.toBeNull()
        expect(paintOf(bar), `${id} ${part}`).toBe(asStyle(tokens.get(token)))
      }
      // Rows in the sidebar, lines of text and the tabs are there too.
      expect(art?.querySelectorAll('[data-art="sidebar-row"]').length).toBeGreaterThanOrEqual(3)
      expect(art?.querySelectorAll('[data-art="text"]').length).toBeGreaterThanOrEqual(3)
      expect(art?.querySelector('[data-art="pane"]')).not.toBeNull()
    },
  )

  it("draws a theme of the user's from its base with its own colors on top", async () => {
    await mountScreen(TWO)
    const art = card('Zed').querySelector<HTMLElement>('[data-theme-art]')
    // Zed is Light with the background set to #abcdef; the rest is Light's.
    expect(paintOf(art)).toBe(asStyle('#abcdef'))
    const light = effectiveTokens({ palette: 'light', overrides: new Map() })
    expect(paintOf(art?.querySelector('[data-art="titlebar"]') ?? null)).toBe(
      asStyle(light.get('titlebar')),
    )
  })

  it('holds no text and no image, and is hidden from assistive technology', async () => {
    await mountScreen(TWO)
    for (const id of ids().filter((one) => one !== 'Broken')) {
      const art = card(id).querySelector<HTMLElement>('[data-theme-art]')
      expect(art?.textContent.trim(), id).toBe('')
      expect(art?.querySelector('img, svg, canvas, text'), id).toBeNull()
      expect(art?.getAttribute('aria-hidden'), id).toBe('true')
    }
  })
})

describe('ISC-1217: the System card is Light beside Dark', () => {
  it('draws Light on its left half and Dark on its right half', async () => {
    await mountScreen(TWO)
    const left = card('system').querySelector<HTMLElement>('[data-theme-art-half="left"]')
    const right = card('system').querySelector<HTMLElement>('[data-theme-art-half="right"]')
    expect(card('system').querySelectorAll('[data-theme-art]')).toHaveLength(2)
    const light = effectiveTokens({ palette: 'light', overrides: new Map() })
    const dark = effectiveTokens({ palette: 'dark', overrides: new Map() })
    expect(paintOf(left)).toBe(asStyle(light.get('background')))
    expect(paintOf(right)).toBe(asStyle(dark.get('background')))
    expect(paintOf(left?.querySelector('[data-art="titlebar"]') ?? null)).toBe(
      asStyle(light.get('titlebar')),
    )
    expect(paintOf(right?.querySelector('[data-art="titlebar"]') ?? null)).toBe(
      asStyle(dark.get('titlebar')),
    )
    // Each picture is cut at the middle, so together they make one.
    expect(left?.style.clipPath).toMatch(/^inset\(0(px)? 50% 0(px)? 0(px)?\)$/)
    expect(right?.style.clipPath).toMatch(/^inset\(0(px)? 0(px)? 0(px)? 50%\)$/)
    // The other cards have one picture, not cut.
    expect(card('dark').querySelectorAll('[data-theme-art]')).toHaveLength(1)
    expect(card('dark').querySelector('[data-theme-art-half]')).toBeNull()
  })
})

describe('ISC-1218: a click or Enter on a card uses the theme, and only it has the thick outline', () => {
  const outlined = (): string[] =>
    ids().filter((id) => card(id).className.split(' ').includes('outline-3'))
  const checked = (): string[] =>
    ids().filter(
      (id) =>
        card(id).querySelector('[data-theme-select]')?.getAttribute('aria-checked') === 'true',
    )

  it('has System in use, and nothing else outlined, when no theme is saved', async () => {
    await mountScreen({ [themeFile('Zed')]: LIGHT_ONE })
    expect(settings.theme).toBe('system')
    expect(outlined()).toEqual(['system'])
    expect(checked()).toEqual(['system'])
  })

  it('writes the id on a click, switches the app and moves the outline', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    expect(outlined()).toEqual(['dark'])
    expect(checked()).toEqual(['dark'])
    await press(card('alpha').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('alpha')
    expect(outlined()).toEqual(['alpha'])
    expect(checked()).toEqual(['alpha'])
    expect(card('alpha').dataset.themeInUse).toBe('true')
    expect(document.querySelectorAll('[data-theme-in-use]')).toHaveLength(1)
    await press(card('light').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(outlined()).toEqual(['light'])
  })

  it("writes the id on Enter, and the card is a focusable radio with the theme's name", async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    const target = card('sepia').querySelector<HTMLElement>('[data-theme-select]')
    expect(target?.getAttribute('role')).toBe('radio')
    expect(target?.getAttribute('aria-label')).toBe('Sepia')
    expect(target?.tabIndex).toBe(0)
    target?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await flush()
    await settledThemes()
    expect(settings.theme).toBe('sepia')
    expect(outlined()).toEqual(['sepia'])
  })

  it('also uses the theme from a click on its name, and says the outline is the ring color, 4px off the card, 3px thick (ISC-1304)', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    await press(card('onyx').querySelector('[data-theme-name]'))
    expect(settings.theme).toBe('onyx')
    expect(card('onyx').className).toContain('outline-ring')
    expect(card('onyx').className).toContain('outline-offset-4')
    expect(card('dark').className).not.toContain('outline-ring')
    expect(card('dark').className).not.toContain('outline-offset-4')
  })

  it('keeps System as a card whose id is "system"', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    await press(card('system').querySelector('[data-theme-select]'))
    expect(settings.theme).toBe('system')
    expect(outlined()).toEqual(['system'])
  })
})

describe('ISC-1219: the footer of a card', () => {
  async function hint(trigger: HTMLElement | null): Promise<string> {
    if (trigger === null) throw new Error('no trigger')
    trigger.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    const text = document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? ''
    trigger.dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }))
    await flush()
    return text.trim()
  }

  it('shows the name of every card', async () => {
    await mountScreen(TWO)
    const names = ids().map((id) => card(id).querySelector('[data-theme-name]')?.textContent.trim())
    expect(names).toEqual([
      'System',
      'Dark',
      'Light',
      'Onyx',
      'Monochrome',
      'Sepia',
      'Fjord',
      'Moss',
      'alpha',
      'Zed',
    ])
  })

  it.each(['dark', 'light', 'onyx', 'monochrome', 'sepia', 'fjord', 'moss', 'system'])(
    'gives %s a copy icon with the Duplicate tooltip and no menu',
    async (id) => {
      await mountScreen(TWO)
      const copy = card(id).querySelector<HTMLElement>('[data-theme-copy]')
      expect(copy?.querySelector('svg')).not.toBeNull()
      expect(copy?.getAttribute('aria-label')).toMatch(/^Duplicate /)
      expect(copy?.textContent.trim()).toBe('')
      expect(card(id).querySelector('[data-theme-menu]')).toBeNull()
      expect(await hint(copy)).toContain('Duplicate')
      // And no native title: the hint is the themed tooltip.
      expect(card(id).querySelector('[title]')).toBeNull()
    },
  )

  it('opens the form for a copy from the copy icon, named after the theme', async () => {
    await mountScreen(TWO)
    await press(card('sepia').querySelector('[data-theme-copy]'))
    const form = document.querySelector<HTMLElement>('[data-theme-new-form]')
    expect(form?.dataset.themeFormKind).toBe('copy')
    expect(nameField().value).toBe('Sepia copy')
    expect(document.activeElement).toBe(nameField())
  })

  it("gives a card of the user's an ellipsis menu and no copy icon", async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "alpha" }' })
    for (const id of ['alpha', 'Zed']) {
      expect(card(id).querySelector('[data-theme-copy]'), id).toBeNull()
      expect(await menuLabels(id), id).toEqual([
        'Edit colors',
        'Duplicate',
        'Rename',
        'Show in folder',
        'Delete',
      ])
      await closeMenu()
    }
  })

  it('shows the themes folder from Show in folder', async () => {
    await mountScreen(TWO)
    await pressMenu('Zed', 'show-folder')
    expect(host.openedFolders).toEqual([MOCK_THEMES_FOLDER])
  })

  it('draws the menu trigger as a bare icon that says whose menu it is', async () => {
    await mountScreen(TWO)
    const trigger = item('Zed').querySelector<HTMLElement>('[data-theme-menu]')
    expect(trigger?.getAttribute('aria-label')).toBe('More actions for Zed')
    expect(trigger?.textContent.trim()).toBe('')
    expect(trigger?.querySelector('svg')).not.toBeNull()
    // The ellipsis is the vertical one, as in the font preset list (ISC-1296).
    expect(trigger?.querySelector('svg.lucide-ellipsis-vertical')).not.toBeNull()
    expect(trigger?.querySelector('svg.lucide-ellipsis')).toBeNull()
    // No border and no background of its own, not even under the pointer.
    expect(trigger?.className).toContain('hover:bg-transparent')
    expect(trigger?.className).toContain('aria-expanded:bg-transparent')
    expect(trigger?.className).not.toContain('aria-expanded:bg-muted')
    expect(trigger?.className).not.toMatch(/\bborder-border\b|\bbg-background\b|\bbg-primary\b/)
  })
})

describe('ISC-1245 and ISC-1246: the dirty dot and the swatches', () => {
  const swatches = (id: string): { token: string; paint: string }[] =>
    [...card(id).querySelectorAll<HTMLElement>('[data-theme-swatch]')].map((swatch) => ({
      token: swatch.dataset.themeSwatch ?? '',
      paint: swatch.style.backgroundColor,
    }))
  const FIVE = ['background', 'card', 'foreground', 'primary', 'accent'] as const
  const THREE = ['background', 'foreground', 'primary'] as const

  it('draws the dot the real tab shows, once, on the active tab only, in primary', async () => {
    await mountScreen(TWO)
    for (const id of [
      'dark',
      'light',
      'onyx',
      'monochrome',
      'sepia',
      'fjord',
      'moss',
      'system',
      'Zed',
    ]) {
      // The System card is two pictures, one dot on each.
      const dots = card(id).querySelectorAll('[data-art="tab-dirty"]')
      expect(dots.length, id).toBe(id === 'system' ? 2 : 1)
      for (const dot of dots) {
        expect(dot.closest('[data-art="tab-active"]'), id).not.toBeNull()
        expect(dot.className, id).toContain('rounded-full')
      }
    }
    const art = card('dark').querySelector<HTMLElement>('[data-theme-art]')
    const primary = effectiveTokens({ palette: 'dark', overrides: new Map() }).get('primary')
    expect(paintOf(art?.querySelector('[data-art="tab-dirty"]'))).toBe(asStyle(primary))
    // Not painted like the label bar next to it, or like the tab it sits on.
    expect(paintOf(art?.querySelector('[data-art="tab-dirty"]'))).not.toBe(
      paintOf(art?.querySelector('[data-art="tab-active"]')),
    )
  })

  it.each(['dark', 'light', 'onyx', 'monochrome', 'sepia', 'fjord', 'moss'] as const)(
    'shows five swatches of %s beside its name: background, card, foreground, primary, accent',
    async (id) => {
      await mountScreen(TWO)
      const tokens = effectiveTokens({ palette: id, overrides: new Map() })
      expect(swatches(id)).toEqual(
        FIVE.map((token) => ({ token, paint: asStyle(tokens.get(token)) })),
      )
      const footer = card(id).querySelector('[data-theme-footer]')
      expect(footer?.querySelector('[data-theme-swatches]')).not.toBeNull()
      // The name's cell comes first, the squares after it, and they are for the eye only.
      expect(footer?.firstElementChild?.querySelector('[data-theme-name]')).not.toBeNull()
      expect(footer?.children[1]?.matches('[data-theme-swatches]')).toBe(true)
      expect(card(id).querySelector('[data-theme-swatches]')?.getAttribute('aria-hidden')).toBe(
        'true',
      )
      expect(card(id).querySelector('[data-theme-swatches] [title]')).toBeNull()
    },
  )

  it('shows three swatches of Light, then three of Dark, on the System card', async () => {
    await mountScreen(TWO)
    const light = effectiveTokens({ palette: 'light', overrides: new Map() })
    const dark = effectiveTokens({ palette: 'dark', overrides: new Map() })
    expect(swatches('system')).toEqual([
      ...THREE.map((token) => ({ token, paint: asStyle(light.get(token)) })),
      ...THREE.map((token) => ({ token, paint: asStyle(dark.get(token)) })),
    ])
  })

  it("shows a user theme's own colors, and a file that cannot be read has none", async () => {
    await mountScreen({ ...TWO, [themeFile('Broken')]: '{ nope' })
    expect(swatches('Zed').find((one) => one.token === 'background')?.paint).toBe(
      asStyle('#abcdef'),
    )
    expect(swatches('Zed')).toHaveLength(5)
    expect(swatches('Broken')).toEqual([])
  })
})

describe('ISC-1308 to ISC-1310: the footer of a card centers the swatches, and a built-in name is never cut', () => {
  const footerOf = (id: string): HTMLElement => {
    const footer = card(id).querySelector<HTMLElement>('[data-theme-footer]')
    if (footer === null) throw new Error(`no footer for ${id}`)
    return footer
  }
  // From 19rem the outer columns are equal, so the squares are at the middle of the card; from 14rem the
  // squares take the room the name leaves and the name is the track that shrinks.
  const EXACT_MIDDLE = '@[19rem]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]'
  const IN_THE_ROOM = '@[14rem]:grid-cols-[minmax(0,max-content)_minmax(min-content,1fr)_auto]'

  it('has the name at the left, the swatches in the middle column and the action in the last (ISC-1308)', async () => {
    await mountScreen(TWO)
    for (const id of ['system', 'dark', 'moss', 'Zed']) {
      const footer = footerOf(id)
      expect(footer.className, id).toContain('grid')
      expect(footer.className, id).toContain(EXACT_MIDDLE)
      expect(footer.className, id).toContain(IN_THE_ROOM)
      expect(footer.children, id).toHaveLength(3)
      const [name, swatches, action] = [...footer.children] as HTMLElement[]
      expect(name?.querySelector('[data-theme-name]'), id).not.toBeNull()
      expect(swatches?.matches('[data-theme-swatches]'), id).toBe(true)
      expect(swatches?.className, id).toContain('col-start-2')
      // The action takes the last column whichever number of columns the footer has.
      expect(action?.className, id).toContain('-col-start-2')
      expect(action?.className, id).toContain('justify-self-end')
    }
    // The card is the container the footer asks about.
    expect(card('dark').className).toContain('@container')
  })

  it('says the whole name in a tooltip when it is cut off, and in no native title (ISC-1309)', async () => {
    await mountScreen(TWO)
    const name = card('Zed').querySelector<HTMLElement>('[data-theme-name]')
    if (name === null) throw new Error('no name')
    expect(name.className).toContain('truncate')
    expect(card('Zed').querySelector('[title]')).toBeNull()
    const hints = (): string[] =>
      [...document.querySelectorAll('[data-hover-hint]')].map((hint) => hint.textContent.trim())
    // Not cut off: nothing to say.
    name.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    name.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hints()).toEqual([])
    name.dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }))
    await flush()
    // Cut off: the tooltip carries all of it. jsdom measures nothing, so the sizes are set.
    Object.defineProperty(name, 'scrollWidth', { configurable: true, value: 300 })
    Object.defineProperty(name, 'clientWidth', { configurable: true, value: 100 })
    name.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    name.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hints().join(' ')).toContain('Zed')
  })

  it('hides the swatches under 14rem, where the names would no longer fit, and drops them while renaming or when broken (ISC-1310)', async () => {
    await mountScreen({ ...TWO, [themeFile('Broken')]: '{ nope' })
    const swatches = card('dark').querySelector<HTMLElement>('[data-theme-swatches]')
    // Hidden until the card is 14rem wide, so a narrower card keeps two columns and the whole name; between
    // 14rem and 19rem they are centered in the room the name leaves.
    expect(swatches?.className).toContain('hidden')
    expect(swatches?.className).toContain('@[14rem]:flex')
    expect(swatches?.className).toContain('justify-self-center')
    expect(footerOf('dark').className).toMatch(/(^| )grid-cols-\[minmax\(0,1fr\)_auto\]( |$)/)
    // A card that cannot be read has no squares and no third column.
    expect(card('Broken').querySelector('[data-theme-swatches]')).toBeNull()
    expect(footerOf('Broken').className).not.toContain(EXACT_MIDDLE)
    expect(footerOf('Broken').className).not.toContain(IN_THE_ROOM)
    // The name field has the whole footer while a theme is renamed.
    await pressMenu('Zed', 'rename')
    await flush()
    expect(card('Zed').querySelector('[data-theme-rename-input]')).not.toBeNull()
    expect(card('Zed').querySelector('[data-theme-swatches]')).toBeNull()
    expect(footerOf('Zed').className).not.toContain(EXACT_MIDDLE)
    expect(footerOf('Zed').className).not.toContain(IN_THE_ROOM)
  })
})

describe('ISC-484: where the focus goes when the menu closes', () => {
  it('returns to the ellipsis button after an item that opens no field', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    await pressMenu('alpha', 'edit')
    await flush()
    expect(document.activeElement).toBe(item('alpha').querySelector('[data-theme-menu]'))
  })
})

const nameField = (): HTMLInputElement => {
  const field = document.querySelector<HTMLInputElement>('[data-theme-new-name]')
  if (field === null) throw new Error('no name field')
  return field
}

describe('ISC-474 and ISC-475: New theme and Duplicate', () => {
  async function openForm(): Promise<void> {
    await press(document.querySelector<HTMLElement>('[data-theme-new]'))
    expect(document.querySelector('[data-theme-new-form]')).not.toBeNull()
  }

  it('shows the form on the card colors: its text is --card-foreground, and the label follows it (ISC-503)', async () => {
    await mountScreen()
    await openForm()
    const form = document.querySelector<HTMLElement>('[data-theme-new-form]')
    expect(form?.classList.contains('bg-card')).toBe(true)
    expect(form?.classList.contains('text-card-foreground')).toBe(true)
    expect(nameField().closest('label')?.className).not.toMatch(/text-foreground/)
  })

  it('makes a theme from the chosen palette, selects it, closes the form and opens the color Sheet on it', async () => {
    await mountScreen()
    await openForm()
    await typeInto(nameField(), 'Birch')
    await chooseStartFrom('sepia')
    expect(document.querySelector('[data-theme-new-from]')?.textContent.trim()).toBe('Sepia')
    await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
    expect(themeStems()).toEqual(['Birch'])
    expect(host.files.read(themeFile('Birch'))).toContain('"base": "sepia"')
    expect(settings.theme).toBe('Birch')
    expect(document.querySelector('[data-theme-new-form]')).toBeNull()
    expect(item('Birch').dataset.themeInUse).toBe('true')
    expect(themeSheetOpen.value).toBe(true)
    expect(document.querySelector('[data-theme-sheet-title]')?.textContent?.trim()).toBe('Birch')
  })

  it('keeps the form open and says why when the name is refused, and opens no Sheet', async () => {
    await mountScreen()
    await openForm()
    await typeInto(nameField(), 'Dark')
    await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
    expect(document.querySelector('[data-theme-new-error]')?.textContent).toContain('built-in')
    expect(themeStems()).toEqual([])
    expect(themeSheetOpen.value).toBe(false)
    await press(document.querySelector<HTMLElement>('[data-theme-new-cancel]'))
    expect(document.querySelector('[data-theme-new-form]')).toBeNull()
  })

  it('asks for the name of a copy, suggesting "<name> copy", and uses the one given', async () => {
    await mountScreen(TWO)
    await press(item('light').querySelector('[data-theme-copy]'))
    const form = document.querySelector<HTMLElement>('[data-theme-new-form]')
    expect(form?.dataset.themeFormKind).toBe('copy')
    expect(nameField().value).toBe('Light copy')
    // The menu closed, and the focus is in the name field, not back on the ellipsis button.
    expect(document.activeElement).toBe(nameField())
    expect(form?.querySelector('[data-theme-new-from]')).toBeNull()
    expect(document.querySelector('[data-theme-copy-of]')?.textContent).toContain('A copy of Light')
    expect(themeStems()).toEqual(['Zed', 'alpha'])
    await typeInto(nameField(), 'My own light')
    await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
    expect(themeStems()).toContain('My own light')
    expect(settings.theme).toBe('My own light')
    expect(parsedName('My own light')).toBe('My own light')
    expect(document.querySelector('[data-theme-new-form]')).toBeNull()
    expect(themeSheetOpen.value).toBe(true)
  })

  it('keeps the suggested name when it is left alone, and never touches the source', async () => {
    await mountScreen(TWO)
    await openMenu('alpha')
    await press(
      document.querySelector<HTMLElement>('[data-theme-menu-content] [data-theme-duplicate]'),
    )
    expect(nameField().value).toBe('alpha copy')
    await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
    expect(themeStems()).toContain('alpha copy')
    expect(host.files.read(themeFile('alpha'))).toBe(DARK_ONE)
  })

  it('refuses a bad or taken name with the reason, writes nothing, and Cancel closes the form', async () => {
    await mountScreen(TWO)
    await openMenu('alpha')
    await press(
      document.querySelector<HTMLElement>('[data-theme-menu-content] [data-theme-duplicate]'),
    )
    for (const [name, reason] of [
      ['', 'Name the theme'],
      ['sepia', 'built-in'],
      ['ZED', 'exists'],
    ] as const) {
      await typeInto(nameField(), name)
      await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
      expect(document.querySelector('[data-theme-new-error]')?.textContent, name).toContain(reason)
    }
    expect(themeStems()).toEqual(['Zed', 'alpha'])
    await press(document.querySelector<HTMLElement>('[data-theme-new-cancel]'))
    expect(document.querySelector('[data-theme-new-form]')).toBeNull()
    expect(themeStems()).toEqual(['Zed', 'alpha'])
  })

  it('opens from the copy icon of a built-in card, and a second request starts clean', async () => {
    await mountScreen({ [MOCK_SETTINGS_FILE]: '{ "theme": "sepia" }' })
    await press(item('sepia').querySelector('[data-theme-copy]'))
    expect(nameField().value).toBe('Sepia copy')
    await typeInto(nameField(), 'half typed')
    await press(document.querySelector<HTMLElement>('[data-theme-new-cancel]'))
    await press(item('sepia').querySelector('[data-theme-copy]'))
    expect(nameField().value).toBe('Sepia copy')
    await typeInto(nameField(), 'Warm')
    await press(document.querySelector<HTMLElement>('[data-theme-new-create]'))
    expect(themeStems()).toEqual(['Warm'])
    expect(parsedName('Warm')).toBe('Warm')
    expect(host.files.read(themeFile('Warm'))).toContain('"base": "sepia"')
  })
})

describe('ISC-481: Edit colors opens the color Sheet', () => {
  it('on Edit colors the theme is selected and the Sheet opens on it; Select alone opens none', async () => {
    await mountScreen({ ...TWO, [MOCK_SETTINGS_FILE]: '{ "theme": "dark" }' })
    await press(button('Zed', 'select'))
    expect(themeSheetOpen.value).toBe(false)
    expect(document.querySelector('[data-theme-sheet]')).toBeNull()
    await pressMenu('alpha', 'edit')
    expect(settings.theme).toBe('alpha')
    expect(themeSheetOpen.value).toBe(true)
    expect(document.querySelector('[data-theme-sheet-title]')?.textContent?.trim()).toBe('alpha')
  })
})

describe('ISC-476: Rename in the list', () => {
  const field = (): HTMLInputElement => {
    const input = document.querySelector<HTMLInputElement>('[data-theme-rename-input]')
    if (input === null) throw new Error('no rename field')
    return input
  }
  const enter = async (): Promise<void> => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await flush()
    await settledThemes()
    await flush()
  }

  it('turns the name into a field with the name in it, and Enter renames', async () => {
    await mountScreen(TWO)
    await pressMenu('Zed', 'rename')
    expect(field().value).toBe('Zed')
    expect(document.activeElement).toBe(field())
    await typeInto(field(), 'Zebra stripes')
    await enter()
    expect(themeStems()).toEqual(['Zebra stripes', 'alpha'])
    expect(settings.theme).toBe('Zebra stripes')
    expect(item('Zebra stripes').querySelector('[data-theme-name]')?.textContent.trim()).toBe(
      'Zebra stripes',
    )
    expect(document.querySelector('[data-theme-rename-input]')).toBeNull()
    expect(toasts.all).toEqual([])
  })

  it('shows the reason under the field for a taken name and keeps the field open', async () => {
    await mountScreen(TWO)
    await pressMenu('Zed', 'rename')
    await typeInto(field(), 'ALPHA')
    await enter()
    expect(document.querySelector('[data-theme-rename-error]')?.textContent).toContain('exists')
    expect(themeStems()).toEqual(['Zed', 'alpha'])
    expect(document.querySelector('[data-theme-rename-input]')).not.toBeNull()
  })

  it('drops the edit on Escape', async () => {
    await mountScreen(TWO)
    await pressMenu('Zed', 'rename')
    await typeInto(field(), 'Something else')
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(document.querySelector('[data-theme-rename-input]')).toBeNull()
    expect(themeStems()).toEqual(['Zed', 'alpha'])
  })
})

describe('ISC-477: Delete in the list', () => {
  const dialog = (): HTMLElement | null =>
    document.querySelector<HTMLElement>('[data-theme-delete-dialog]')

  it('asks first, naming the theme, and Cancel changes nothing', async () => {
    await mountScreen(TWO)
    await pressMenu('alpha', 'delete')
    expect(dialog()?.textContent).toContain('Delete alpha?')
    expect(dialog()?.textContent).toContain('Recycle Bin')
    await press(document.querySelector<HTMLElement>('[data-theme-delete-cancel]'))
    expect(dialog()).toBeNull()
    expect(themeStems()).toEqual(['Zed', 'alpha'])
    expect(host.recycled).toEqual([])
  })

  it('sends the file to the bin on confirm', async () => {
    await mountScreen(TWO)
    await pressMenu('alpha', 'delete')
    await press(document.querySelector<HTMLElement>('[data-theme-delete-confirm]'))
    expect(themeStems()).toEqual(['Zed'])
    expect(host.recycled.map((one) => one.path)).toEqual([themeFile('alpha')])
    expect(ids()).not.toContain('alpha')
  })

  it('says Dark is used instead when the theme in use is deleted, and does it', async () => {
    await mountScreen(TWO)
    await pressMenu('Zed', 'delete')
    expect(dialog()?.textContent).toContain('Dark is used instead')
    await press(document.querySelector<HTMLElement>('[data-theme-delete-confirm]'))
    expect(settings.theme).toBe('dark')
    expect(item('dark').dataset.themeInUse).toBe('true')
  })

  it('keeps the theme in the list when there is no Recycle Bin', async () => {
    await mountScreen(TWO, { noRecycleBin: true })
    await pressMenu('alpha', 'delete')
    await press(document.querySelector<HTMLElement>('[data-theme-delete-confirm]'))
    expect(themeStems()).toEqual(['Zed', 'alpha'])
    expect(ids()).toContain('alpha')
    expect(toasts.last).toContain('Recycle Bin')
  })
})

describe('ISC-488 and ISC-489: the form for a new theme or a copy', () => {
  async function openNew(): Promise<HTMLElement> {
    await mountScreen()
    await press(document.querySelector<HTMLElement>('[data-theme-new]'))
    const form = document.querySelector<HTMLElement>('[data-theme-new-form]')
    if (form === null) throw new Error('no form')
    return form
  }

  it('has "Start from" as one select with the theme in use chosen, and moving it moves the choice', async () => {
    const form = await openNew()
    const trigger = form.querySelector<HTMLElement>('[data-theme-new-from]')
    expect(trigger?.getAttribute('role')).toBe('combobox')
    expect(trigger?.getAttribute('aria-label')).toBe('Start from')
    expect(form.querySelector('[data-slot="toggle-group"]')).toBeNull()
    expect(trigger?.textContent.trim()).toBe('The theme in use')
    await chooseStartFrom('sepia')
    expect(trigger?.textContent.trim()).toBe('Sepia')
    await chooseStartFrom('sepia')
    expect(trigger?.textContent.trim()).toBe('Sepia')
  })

  it('puts the field right after the label "Name", on the same line, in New theme', async () => {
    const form = await openNew()
    const label = form.querySelector('label')
    expect(label?.firstElementChild?.textContent).toBe('Name')
    expect(label?.textContent?.trim()).toBe('Name')
    expect(label?.children[1]).toBe(form.querySelector('[data-theme-new-name]'))
    expect(label?.className).toContain('flex')
    expect(label?.className).not.toContain('grid')
  })

  it('says "Name", not "Name of the copy", for a copy too', async () => {
    await mountScreen(TWO)
    await press(item('light').querySelector('[data-theme-copy]'))
    const label = document.querySelector('[data-theme-new-form] label')
    expect(label?.textContent?.trim()).toBe('Name')
    expect(label?.children[1]).toBe(document.querySelector('[data-theme-new-name]'))
    expect(document.body.textContent).not.toContain('Name of the copy')
  })
})

describe('ISC-1262 to ISC-1264: the gaps, three cards to a row, and New theme in the heading row', () => {
  const REM = 16
  const MAX_CARD = 20
  const MIN_CARD = 15
  /** What a card may shrink to for a column count of four and more, and for two. */
  const SHRINK_CARD = 16
  const MAX_COLUMNS = 4
  const GAP = 3
  const PAD = 1

  const gridClasses = async (): Promise<string> => {
    await mountScreen(TWO)
    return document.querySelector<HTMLElement>('[data-theme-grid]')?.className ?? ''
  }

  /** The number of columns the grid's classes give a section of this width in rem, as CSS would. */
  const columnsAt = (classes: string, width: number): number => {
    let columns = Number(
      /(?:^|\s)grid-cols-\[(?:repeat\((\d+),)?minmax\(0,20rem\)/.exec(classes)?.[1] ?? 1,
    )
    let from = -1
    for (const match of classes.matchAll(
      /(?:^|\s)@\[(\d+(?:\.\d+)?)rem\]:grid-cols-\[repeat\((\d+),minmax\(0,20rem\)\)\]/g,
    )) {
      const start = Number(match[1])
      if (start <= width && start > from) {
        from = start
        columns = Number(match[2])
      }
    }
    return columns
  }

  it('has gaps of 3rem across and down, twice the 1.5rem of T11, and room for the outline (ISC-1262)', async () => {
    const classes = await gridClasses()
    expect(classes).toMatch(/(?:^|\s)gap-12(?:\s|$)/)
    expect(classes).not.toMatch(/(?:^|\s)gap-(?:x|y)-/)
    // 3rem is 48px: 12 * 4 = 48 against the 6px the outline reaches (4px offset, 2px thick).
    expect(12 * 4).toBe(2 * 1.5 * REM)
    expect(classes).toMatch(/(?:^|\s)p-2(?:\s|$)/)
  })

  it('shows at least three cards whenever three at 15rem fit, and shrinks the cards to make the room (ISC-1263)', async () => {
    const classes = await gridClasses()
    let widest = 0
    for (let section = 15; section <= 160; section += 0.25) {
      const columns = columnsAt(classes, section)
      const room = section - PAD
      const card = Math.min(MAX_CARD, (room - (columns - 1) * GAP) / columns)
      // Never wider than 20rem, never narrower than 15rem unless the pane is.
      expect(card, `${String(section)}rem`).toBeLessThanOrEqual(MAX_CARD)
      if (room >= MIN_CARD) expect(card, `${String(section)}rem`).toBeGreaterThanOrEqual(MIN_CARD)
      // Three at 15rem fit from 52rem: from there on a row holds three or more.
      if (section >= 3 * MIN_CARD + 2 * GAP + PAD)
        expect(columns, `${String(section)}rem`).toBeGreaterThanOrEqual(3)
      // A column count that needs cards under 16rem is only the third.
      if (columns !== 3 && columns > 1 && room >= 0) {
        expect(
          (room - (columns - 1) * GAP) / columns,
          `${String(section)}rem`,
        ).toBeGreaterThanOrEqual(SHRINK_CARD)
      }
      // Up to four columns, no column count leaves room for one more at 16rem, or for a third at
      // 15rem; four is the most there are (ISC-1285), so wider sections leave the space empty.
      expect(columns, `${String(section)}rem`).toBeLessThanOrEqual(MAX_COLUMNS)
      const more = columns + 1
      const fits = more === 3 ? MIN_CARD : SHRINK_CARD
      if (columns < MAX_COLUMNS)
        expect(more * fits + (more - 1) * GAP + PAD, `${String(section)}rem`).toBeGreaterThan(
          section,
        )
      widest = Math.max(widest, columns)
    }
    expect(widest).toBe(MAX_COLUMNS)
    // The case of the owner's screenshot: two 20rem cards, room for most of a third (about 52rem).
    expect(columnsAt(classes, 2 * MAX_CARD + GAP + PAD)).toBe(2)
    expect(columnsAt(classes, 3 * MIN_CARD + 2 * GAP + PAD)).toBe(3)
    expect(columnsAt(classes, 52)).toBe(3)
    // The widths the grid had before: one at a phone's width, two as soon as 16rem cards do fit.
    expect(columnsAt(classes, 20)).toBe(1)
    expect(columnsAt(classes, 36)).toBe(2)
    expect(columnsAt(classes, 35.5)).toBe(1)
  })

  it('never holds more than four cards in a row, however wide the section is (ISC-1285)', async () => {
    const classes = await gridClasses()
    const counts = [...classes.matchAll(/grid-cols-\[repeat\((\d+),/g)].map((match) =>
      Number(match[1]),
    )
    expect(Math.max(...counts)).toBe(MAX_COLUMNS)
    for (const section of [74, 93, 112, 131, 150, 200, 400])
      expect(columnsAt(classes, section), `${String(section)}rem`).toBe(MAX_COLUMNS)
    expect(columnsAt(classes, 73.75)).toBe(3)
  })

  it('puts New theme in the heading row at the right, before the cards, not under them (ISC-1264)', async () => {
    await mountScreen(TWO)
    const header = document.querySelector<HTMLElement>('[data-theme-header]')
    const heading = header?.querySelector('[data-settings-themes-heading]')
    const button = header?.querySelector('[data-theme-new]')
    expect(heading?.textContent.trim()).toBe('Themes')
    expect(button).not.toBeNull()
    // The heading first, the button last, spread apart: the same arrangement as a setting row.
    expect(header?.firstElementChild).toBe(heading)
    expect(header?.lastElementChild).toBe(button)
    expect(header?.className).toContain('justify-between')
    expect(document.querySelectorAll('[data-theme-new]')).toHaveLength(1)
    const grid = document.querySelector('[data-theme-grid]') as Node
    expect(header?.compareDocumentPosition(grid)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    // It is not in the section the cards are in, which a draft in the Sheet dims.
    expect(document.querySelector('[data-theme-list] [data-theme-new]')).toBeNull()
  })
})

describe('ISC-1300 to ISC-1302: the menu of a theme card, and the lock on the built-in ones', () => {
  it('ISC-1300: puts Show in folder before a separator and Delete, in a menu with an icon on every item', async () => {
    await mountScreen(TWO)
    const items = await openMenu('Zed')
    const menu = document.querySelector('[data-theme-menu-content]')
    expect(items.map((one) => one.textContent.trim())).toEqual([
      'Edit colors',
      'Duplicate',
      'Rename',
      'Show in folder',
      'Delete',
    ])
    // The separator sits between the last two items.
    const children = [...(menu?.children ?? [])]
    const at = (el: Element): number => children.indexOf(el)
    const separator = menu?.querySelector('[role="separator"]')
    expect(menu?.querySelectorAll('[role="separator"]')).toHaveLength(1)
    expect(separator).not.toBeNull()
    expect(at(separator!)).toBe(at(items[3] as Element) + 1)
    expect(at(items[4] as Element)).toBe(at(separator!) + 1)
    // ISC-1301: each item draws an icon, the one of its kind.
    const icons = items.map((one) => one.querySelector('svg')?.getAttribute('class') ?? '')
    expect(icons[0]).toContain('lucide-palette')
    expect(icons[1]).toContain('lucide-copy')
    expect(icons[2]).toContain('lucide-pencil')
    expect(icons[3]).toContain('lucide-folder-open')
    expect(icons[4]).toContain('lucide-trash')
    await closeMenu()
  })

  it('has no separator in the menu of a theme that cannot be read, which holds only Delete', async () => {
    await mountScreen({ ...TWO, [`${MOCK_THEMES_FOLDER}/Broken.json`]: '{ nope' })
    await openMenu('Broken')
    expect(document.querySelector('[data-theme-menu-content] [role="separator"]')).toBeNull()
    await closeMenu()
  })

  it('ISC-1302: marks each built-in card, System included, with the gray lock and a Built-in tooltip, and no other', async () => {
    await mountScreen(TWO)
    for (const id of ['system', 'dark', 'light', 'onyx', 'monochrome', 'sepia', 'fjord', 'moss']) {
      const mark = card(id).querySelector<HTMLElement>('[data-theme-builtin]')
      expect(mark, id).not.toBeNull()
      expect(mark?.getAttribute('role')).toBe('img')
      expect(mark?.getAttribute('aria-label')).toBe('Built-in')
      expect(mark?.className).toContain('text-muted-foreground')
      expect(mark?.querySelector('svg.lucide-lock')).not.toBeNull()
      expect(mark?.previousElementSibling?.matches('[data-theme-name]'), id).toBe(true)
    }
    for (const id of ['alpha', 'Zed']) {
      expect(card(id).querySelector('[data-theme-builtin]'), id).toBeNull()
    }
    const mark = card('sepia').querySelector<HTMLElement>('[data-theme-builtin]')
    mark?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    mark?.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(document.querySelector('[data-hover-hint]')?.textContent.trim()).toContain('Built-in')
  })
})
