// @vitest-environment jsdom
/**
 * The font preset list and its preview (P9.1-T40, ISC-732 and ISC-733; P9.3-T5, ISC-1205 to
 * ISC-1209; P9.3-T12, ISC-1247 to ISC-1251): filter box, a list that scrolls inside itself, the Built-in lock icon, contextual Update /
 * Save as new / New toolbar, the vertical-ellipsis menu of a user's preset (Update from current,
 * Duplicate, inline Rename, Show in folder, confirmed Delete) and the Duplicate button of a built-in
 * (P9.3-T30, ISC-1295 to ISC-1297), neither applying the row, the title of the preview (ISC-1294), the preview of the active
 * preset beside the list, the creation form in the list column and the active row kept in view.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetDocumentFonts } from '@/editor/documentFonts'
import { loadFontPresets, resetFontPresetsState } from '@/features/fontPresets/store'
import FontPresetList from '@/features/settings/FontPresetList.vue'
import { loadSettings, resetSettingsState, settledSettings } from '@/features/settings/store'
import { serializeFontPreset } from '@/lib/fontPresetFile'
import { PRESET_HEADING_SCALE } from '@/lib/fontPresets'
import { resetSettings, settings } from '@/lib/settings'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_FONT_PRESETS_FOLDER,
  MOCK_SETTINGS_FILE,
  type MockHost,
} from '@/platform/mock'
import { toasts } from '../helpers/toasts'
import '../helpers/tooltips'

let host: MockHost
let app: App | undefined
let root: HTMLElement | undefined
let selected: string[] = []

async function flush(): Promise<void> {
  await settledSettings()
  await new Promise((resolve) => setTimeout(resolve, 15))
  await nextTick()
  await nextTick()
}

async function mountList(
  files: Record<string, string> = {},
  props: { customized?: boolean } = {},
): Promise<void> {
  host = createMockHost({ files })
  setHost(host)
  await loadSettings()
  await loadFontPresets()
  app?.unmount()
  root?.remove()
  selected = []
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () =>
      h(TooltipProvider, { delayDuration: 0 }, () =>
        h(FontPresetList, {
          modelValue: settings.fonts.preset,
          customized: props.customized ?? false,
          density: settings.fonts.density,
          onSelect: (id: string) => {
            selected.push(id)
          },
        }),
      ),
  })
  app.mount(root)
  await flush()
}

beforeEach(() => {
  document.body.innerHTML = ''
  toasts.clear()
  resetSettings()
  resetSettingsState()
  resetFontPresetsState()
  resetDocumentFonts()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  root?.remove()
  root = undefined
  setHost(undefined)
})

describe('ISC-732: filter, scrollable list, Built-in icons and toolbar', () => {
  it('renders a capped scrollable list, Built-in icons on built-ins only, and filters by name or font', async () => {
    const customText = serializeFontPreset({
      name: 'Nordic Note',
      heading: 'Georgia',
      body: 'Verdana',
      code: 'Fira Code',
      size: 18,
      lineHeight: 1.6,
      codeSize: 14,
      codeLineHeight: 1.5,
      headingScale: PRESET_HEADING_SCALE,
    })
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Nordic Note.json`]: customText })

    const grid = document.querySelector<HTMLElement>('[data-font-preset-list]')
    expect(grid?.className).toContain('overflow-y-auto')
    expect(grid?.className).toContain('h-[calc(')

    for (const id of ['system', 'editorial', 'modern', 'journal']) {
      expect(
        document.querySelector(`[data-font-preset-row="${id}"] [data-font-preset-builtin]`),
        id,
      ).not.toBeNull()
    }
    expect(
      document.querySelector('[data-font-preset-row="Nordic Note"] [data-font-preset-builtin]'),
    ).toBeNull()

    // Filter by font name matches Editorial (Lora) only.
    const filter = document.querySelector<HTMLInputElement>('[data-font-preset-filter]')
    expect(filter).not.toBeNull()
    if (filter === null) return
    filter.value = 'lora'
    filter.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const visible = [...document.querySelectorAll<HTMLElement>('[data-font-preset-row]')].map(
      (el) => el.dataset.fontPresetRow,
    )
    expect(visible).toEqual(['editorial'])

    // Filter by custom preset name matches Nordic Note.
    filter.value = 'nordic'
    filter.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const visibleCustom = [...document.querySelectorAll<HTMLElement>('[data-font-preset-row]')].map(
      (el) => el.dataset.fontPresetRow,
    )
    expect(visibleCustom).toEqual(['Nordic Note'])
  })

  it('shows New preset always, Save as new when customized, and Update preset only for customized custom presets', async () => {
    const customText = serializeFontPreset({
      name: 'Studio',
      heading: 'Montserrat',
      body: 'Lora',
      code: 'JetBrains Mono',
      size: 18,
      lineHeight: 1.6,
      codeSize: 14,
      codeLineHeight: 1.5,
      headingScale: PRESET_HEADING_SCALE,
    })
    await mountList(
      {
        [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: customText,
        [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'editorial' } }),
      },
      { customized: true },
    )
    expect(document.querySelector('[data-font-preset-new]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-save-new]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-update]')).toBeNull()

    await mountList(
      {
        [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: customText,
        [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'Studio' } }),
      },
      { customized: true },
    )
    expect(document.querySelector('[data-font-preset-update]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-save-new]')).not.toBeNull()
  })
})

describe('ISC-733: the row menu does not apply the row and exposes built-in vs custom actions', () => {
  it('clicking the ellipsis trigger of a custom preset does not emit select', async () => {
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio') })
    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-font-preset-row="Studio"] [data-font-preset-menu]',
    )
    expect(trigger).not.toBeNull()
    trigger?.click()
    await nextTick()
    expect(selected).toEqual([])
  })

  it('clicking Duplicate on a built-in opens the form and does not emit select', async () => {
    await mountList()
    const button = document.querySelector<HTMLButtonElement>(
      '[data-font-preset-row="editorial"] [data-font-preset-duplicate]',
    )
    expect(button).not.toBeNull()
    button?.click()
    await flush()
    expect(selected).toEqual([])
    expect(document.querySelector('[data-font-preset-form]')).not.toBeNull()
  })

  it('creates a new custom preset via the inline form and validates built-in name collisions', async () => {
    await mountList()
    const newBtn = document.querySelector<HTMLButtonElement>('[data-font-preset-new]')
    newBtn?.click()
    await nextTick()
    const input = document.querySelector<HTMLInputElement>('[data-font-preset-name-input]')
    const form = document.querySelector<HTMLFormElement>('[data-font-preset-form]')
    expect(input).not.toBeNull()
    expect(form).not.toBeNull()
    if (input === null || form === null) return

    // Built-in name collision is refused inline.
    input.value = 'Editorial'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(document.querySelector('[data-font-preset-form-error]')?.textContent).toContain(
      'built-in',
    )

    // Valid name creates and selects the preset, closing the form.
    input.value = 'Atelier'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(document.querySelector('[data-font-preset-form]')).toBeNull()
    expect(settings.fonts.preset).toBe('Atelier')
    expect(document.querySelector('[data-font-preset-row="Atelier"]')).not.toBeNull()
  })

  it('opens the ellipsis menu on custom cards with the right actions, and deletes via confirmation', async () => {
    const customText = serializeFontPreset({
      name: 'Studio',
      heading: 'Montserrat',
      body: 'Lora',
      code: 'JetBrains Mono',
      size: 18,
      lineHeight: 1.6,
      codeSize: 14,
      codeLineHeight: 1.5,
      headingScale: PRESET_HEADING_SCALE,
    })
    await mountList(
      {
        [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: customText,
        [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'Studio' } }),
      },
      { customized: true },
    )

    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-font-preset-row="Studio"] [data-font-preset-menu]',
    )
    if (trigger === null) throw new Error('no menu on Studio')
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await flush()
    const customActions = [
      ...document.querySelectorAll<HTMLElement>('[data-font-preset-action]'),
    ].map((el) => el.dataset.fontPresetAction ?? '')
    expect(customActions).toEqual(['update', 'duplicate', 'rename', 'show-folder', 'delete'])

    // Click Delete → confirmation dialog opens → confirm deletes to Recycle Bin & falls back to system.
    const deleteItem = document.querySelector<HTMLElement>('[data-font-preset-action="delete"]')
    deleteItem?.click()
    await flush()
    const confirmBtn = document.querySelector<HTMLButtonElement>(
      '[data-font-preset-delete-confirm]',
    )
    expect(confirmBtn).not.toBeNull()
    confirmBtn?.click()
    await flush()
    expect(settings.fonts.preset).toBe('system')
    expect(document.querySelector('[data-font-preset-row="Studio"]')).toBeNull()
  })
})

const presetJson = (name: string): string =>
  serializeFontPreset({
    name,
    heading: 'Montserrat',
    body: 'Lora',
    code: 'JetBrains Mono',
    size: 18,
    lineHeight: 1.6,
    codeSize: 14,
    codeLineHeight: 1.5,
    headingScale: PRESET_HEADING_SCALE,
  })

const rect = (top: number, height: number): DOMRect => ({
  top,
  bottom: top + height,
  height,
  left: 0,
  right: 300,
  width: 300,
  x: 0,
  y: top,
  toJSON: () => ({}),
})

/**
 * jsdom has no layout, so the list is 200 px high and each row 40 px, at the place its position and
 * the list's scroll give it. Returns what undoes it.
 */
function mockLayout(): () => void {
  const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ): DOMRect {
    if (this.hasAttribute('data-font-preset-list')) return rect(0, 200)
    if (this.hasAttribute('data-font-preset-row')) {
      const list = this.closest<HTMLElement>('[data-font-preset-list]')
      const rows = [...(list?.querySelectorAll('[data-font-preset-row]') ?? [])]
      return rect(rows.indexOf(this) * 40 - (list?.scrollTop ?? 0), 40)
    }
    return rect(0, 0)
  })
  return () => spy.mockRestore()
}

/** Whether the row of the preset is wholly inside the 200 px list at its scroll. */
function inView(id: string): boolean {
  const list = document.querySelector<HTMLElement>('[data-font-preset-list]')
  const rows = [...(list?.querySelectorAll('[data-font-preset-row]') ?? [])]
  const at = rows.findIndex((row) => (row as HTMLElement).dataset.fontPresetRow === id)
  if (list === null || at < 0) return false
  const top = at * 40 - list.scrollTop
  return top >= 0 && top + 40 <= 200
}

describe('ISC-739: the list shows its scrollbar only while it scrolls', () => {
  it('sets data-scrolling="true" on user scroll and clears it after idle', async () => {
    await mountList()
    const list = document.querySelector<HTMLElement>('[data-font-preset-list]')
    if (list === null) throw new Error('no list')
    expect(list.dataset.scrolling).toBeUndefined()
    list.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(list.dataset.scrolling).toBe('true')
    await new Promise((resolve) => setTimeout(resolve, 900))
    await nextTick()
    expect(list.dataset.scrolling).toBeUndefined()
  })
})

describe('ISC-740: the layout does not depend on how many presets there are', () => {
  it('is the same list and preview with the eight built-ins as with a dozen more, and has no grid of cards', async () => {
    const layoutOf = (): string =>
      document.querySelector('[data-font-presets-layout]')?.className ?? ''
    const listOf = (): string => document.querySelector('[data-font-preset-list]')?.className ?? ''
    await mountList()
    const few = [layoutOf(), listOf()]
    const files: Record<string, string> = {}
    for (let at = 1; at <= 12; at += 1) {
      const name = `Extra ${String(at)}`
      files[`${MOCK_FONT_PRESETS_FOLDER}/${name}.json`] = presetJson(name)
    }
    await mountList(files)
    expect(document.querySelectorAll('[data-font-preset-row]').length).toBe(20)
    expect([layoutOf(), listOf()]).toEqual(few)
    expect(document.querySelector('[data-font-presets]')?.outerHTML).not.toMatch(/grid-cols-3/)
  })
})

describe('ISC-1205: the list and the preview are two columns, stacked when narrow', () => {
  it('lays them out in a container-query grid: a list of 24rem and the preview, one column below 56rem', async () => {
    await mountList()
    const layout = document.querySelector<HTMLElement>('[data-font-presets-layout]')
    expect(layout?.className).toContain('grid-cols-1')
    expect(layout?.className).toContain('@[56rem]:grid-cols-[24rem_minmax(0,1fr)]')
    expect(document.querySelector('[data-font-presets]')?.className).toContain('@container')
    // The list is the first column, the preview of the active preset the second.
    const [first, second] = [...(layout?.children ?? [])]
    expect(first?.querySelector('[data-font-preset-list]')).not.toBeNull()
    expect(second?.matches('[data-font-preset-preview]')).toBe(true)
    expect(second?.getAttribute('data-font-preset-preview')).toBe(settings.fonts.preset)
  })

  it('shows the preview of the preset in use, with its fonts and size', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'editorial' } }) })
    const preview = document.querySelector('[data-font-preset-preview]')
    expect(preview?.getAttribute('data-font-preset-preview')).toBe('editorial')
    expect(preview?.querySelector('[data-font-preset-preview-name]')?.textContent.trim()).toBe(
      'Editorial',
    )
    // The fonts and the size are in the row of the preset, not in the card.
    expect(preview?.querySelector('[data-font-preset-meta]')).toBeNull()
    expect(preview?.textContent).not.toContain('Montserrat')
    expect(
      document
        .querySelector('[data-font-preset-row="editorial"] [data-font-preset-fonts]')
        ?.textContent.trim(),
    ).toBe('Montserrat · Lora · JetBrains Mono')
    expect(preview?.querySelector('[data-font-preset-heading]')).not.toBeNull()
    settings.fonts.preset = 'modern'
    await flush()
    expect(
      document
        .querySelector('[data-font-preset-preview]')
        ?.getAttribute('data-font-preset-preview'),
    ).toBe('modern')
  })
})

describe('ISC-1206: a row is the name, a Built-in lock icon and Duplicate or a menu; the active row is selected', () => {
  it('shows each, with the actions the card menu had, and marks only the active row', async () => {
    await mountList({
      [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio'),
      [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'modern' } }),
    })
    const rows = [...document.querySelectorAll<HTMLElement>('[data-font-preset-row]')]
    expect(
      rows.map((row) => row.querySelector('[data-font-preset-label]')?.textContent.trim()),
    ).toEqual([
      'Almanac',
      'Blueprint',
      'Editorial',
      'Gazette',
      'Journal',
      'Modern',
      'Studio',
      'System',
      'System Monospace',
    ])
    for (const row of rows) {
      const builtIn = row.querySelector('[data-font-preset-builtin]') !== null
      expect(builtIn, row.dataset.fontPresetRow).toBe(row.dataset.fontPresetRow !== 'Studio')
      // A built-in has only Duplicate, as an icon button; a preset of the user's has the menu.
      expect(
        row.querySelector('[data-font-preset-duplicate]') !== null,
        row.dataset.fontPresetRow,
      ).toBe(builtIn)
      expect(row.querySelector('[data-font-preset-menu]') !== null, row.dataset.fontPresetRow).toBe(
        !builtIn,
      )
    }
    const active = rows.filter((row) => row.dataset.active === 'true')
    expect(active.map((row) => row.dataset.fontPresetRow)).toEqual(['modern'])
    // The row in use has the outline of a theme card, 3px wide and 2px off the row; the others have none.
    expect(active[0]?.className).toContain('outline-3')
    expect(active[0]?.className).toContain('outline-offset-2')
    expect(active[0]?.className).toContain('outline-ring')
    // A keyboard focus must not take the outline away: `focus-visible:outline-none` would set
    // outline-style to none on the row in use (found with Tab in the real browser).
    expect(active[0]?.className).not.toContain('outline-none')
    expect(active[0]?.getAttribute('aria-checked')).toBe('true')
    for (const row of rows.filter((other) => other !== active[0])) {
      expect(row.className, row.dataset.fontPresetRow).not.toContain('outline-3')
      expect(row.className, row.dataset.fontPresetRow).not.toContain('outline-ring')
      expect(row.className, row.dataset.fontPresetRow).toContain('focus-visible:outline-none')
      expect(row.getAttribute('aria-checked')).toBe('false')
    }
    // A built-in has Duplicate; the custom preset adds Rename and Delete.
    const open = async (id: string): Promise<string[]> => {
      const trigger = document.querySelector<HTMLElement>(
        `[data-font-preset-row="${id}"] [data-font-preset-menu]`,
      )
      trigger?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
      await flush()
      const actions = [...document.querySelectorAll<HTMLElement>('[data-font-preset-action]')].map(
        (el) => el.dataset.fontPresetAction ?? '',
      )
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flush()
      return actions
    }
    // A built-in has no menu at all, only the Duplicate button: the folder holds the user's presets.
    expect(
      document.querySelector('[data-font-preset-row="journal"] [data-font-preset-menu]'),
    ).toBeNull()
    expect(
      document.querySelector('[data-font-preset-row="journal"] [data-font-preset-duplicate]'),
    ).not.toBeNull()
    // Show in folder shows the font-presets folder, from the row of a preset of the user's.
    const trigger = document.querySelector<HTMLElement>(
      '[data-font-preset-row="Studio"] [data-font-preset-menu]',
    )
    trigger?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await flush()
    document.querySelector<HTMLElement>('[data-font-preset-action="show-folder"]')?.click()
    await flush()
    expect(host.openedFolders).toContain(MOCK_FONT_PRESETS_FOLDER)
    expect(await open('Studio')).toEqual(['duplicate', 'rename', 'show-folder', 'delete'])
  })
})

describe('ISC-1207: a click or Enter on a row applies the preset', () => {
  it('emits the preset of the row clicked, and of the row Enter or Space is pressed on', async () => {
    await mountList()
    const row = (id: string): HTMLElement => {
      const found = document.querySelector<HTMLElement>(`[data-font-preset-row="${id}"]`)
      if (found === null) throw new Error(`no row ${id}`)
      return found
    }
    row('modern').click()
    await nextTick()
    row('journal').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    row('editorial').dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await nextTick()
    expect(selected).toEqual(['modern', 'journal', 'editorial'])
    // The Duplicate button on a row is not the row: it applies nothing.
    row('modern').querySelector<HTMLElement>('[data-font-preset-duplicate]')?.click()
    await nextTick()
    expect(selected).toEqual(['modern', 'journal', 'editorial'])
  })
})

describe('ISC-1208: New preset puts its form in the list column in place of the filter and the button', () => {
  it('takes their place, and Cancel and Create bring them back', async () => {
    await mountList()
    const toolbar = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('[data-font-preset-toolbar]')
    const form = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('[data-font-preset-form]')
    const column = document.querySelector('[data-font-preset-list-column]')
    expect(toolbar()?.querySelector('[data-font-preset-filter]')).not.toBeNull()
    expect(form()).toBeNull()

    document.querySelector<HTMLButtonElement>('[data-font-preset-new]')?.click()
    await flush()
    expect(form()).not.toBeNull()
    expect(column?.contains(form())).toBe(true)
    expect(toolbar()).toBeNull()
    expect(document.querySelector('[data-font-preset-filter]')).toBeNull()
    expect(document.querySelector('[data-font-preset-new]')).toBeNull()
    // The list stays under it, and the preview stays beside it.
    expect(column?.querySelector('[data-font-preset-list]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-preview]')).not.toBeNull()

    const cancel = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-font-preset-form] button'),
    ].find((button) => button.textContent.trim() === 'Cancel')
    cancel?.click()
    await flush()
    expect(form()).toBeNull()
    expect(document.querySelector('[data-font-preset-filter]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-new]')).not.toBeNull()

    document.querySelector<HTMLButtonElement>('[data-font-preset-new]')?.click()
    await flush()
    const input = document.querySelector<HTMLInputElement>('[data-font-preset-name-input]')
    if (input === null) throw new Error('no name field')
    input.value = 'Atelier'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    document
      .querySelector('[data-font-preset-form]')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(form()).toBeNull()
    expect(document.querySelector('[data-font-preset-filter]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-new]')).not.toBeNull()
    expect(document.querySelector('[data-font-preset-row="Atelier"]')).not.toBeNull()
  })
})

describe('ISC-1248 and ISC-1258: a row has two lines, and the list is seven rows tall', () => {
  const FONTS = 'Montserrat · Lora · JetBrains Mono'

  it('puts the name, the Built-in lock icon and Duplicate on line 1, and the fonts and the size on line 2', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'editorial' } }) })
    const row = document.querySelector<HTMLElement>('[data-font-preset-row="editorial"]')
    const lines = [...(row?.children ?? [])]
    expect(lines).toHaveLength(2)
    const [first, second] = lines
    expect(first?.querySelector('[data-font-preset-label]')?.textContent.trim()).toBe('Editorial')
    expect(first?.querySelector('[data-font-preset-builtin]')).not.toBeNull()
    expect(first?.querySelector('[data-font-preset-duplicate]')).not.toBeNull()
    expect(first?.querySelector('[data-font-preset-menu]')).toBeNull()
    expect(first?.querySelector('[data-font-preset-fonts], [data-font-preset-size]')).toBeNull()
    const fonts = second?.querySelector<HTMLElement>('[data-font-preset-fonts]')
    const size = second?.querySelector<HTMLElement>('[data-font-preset-size]')
    expect(fonts?.textContent.trim()).toBe(FONTS)
    expect(size?.textContent.trim()).toBe('18px / 1.6')
    // The fonts on the left, cut short with an ellipsis; the size on the right, never cut.
    expect(fonts?.className).toContain('truncate')
    expect(fonts?.className).toContain('min-w-0')
    expect(size?.className).toContain('shrink-0')
    expect(size?.className).not.toContain('truncate')
    expect(second?.firstElementChild).toBe(fonts)
    expect(second?.lastElementChild).toBe(size)
  })

  it('shows the size of the density in force', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { density: 'compact' } }) })
    const size = (id: string): string | undefined =>
      document
        .querySelector(`[data-font-preset-row="${id}"] [data-font-preset-size]`)
        ?.textContent.trim()
    expect(size('editorial')).toBe('15px / 1.5')
    expect(size('system')).not.toBe('16px / 1.6')
  })

  /** jsdom measures nothing: this is a text of 300px in a box of 100px. */
  function cutOff(el: HTMLElement): void {
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 300 })
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 100 })
  }
  const hintText = (): string =>
    [...document.querySelectorAll('[data-hover-hint]')][0]?.textContent.trim() ?? ''

  it('says the whole combination in a tooltip when it is cut off, and has no native title', async () => {
    await mountList()
    const fonts = document.querySelector<HTMLElement>(
      '[data-font-preset-row="editorial"] [data-font-preset-fonts]',
    )
    if (fonts === null) throw new Error('no fonts line')
    expect(document.querySelector('[data-font-preset-list] [title]')).toBeNull()
    // Not cut off: nothing to say.
    fonts.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    fonts.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hintText()).toBe('')
    fonts.dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }))
    await flush()
    // Cut off: the tooltip carries all of it.
    cutOff(fonts)
    fonts.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    fonts.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hintText()).toContain(FONTS)
  })

  it('says a long name in full in a tooltip too', async () => {
    const name = 'A very long preset name that cannot fit in sixteen rem of list'
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/${name}.json`]: presetJson(name) })
    const label = document.querySelector<HTMLElement>(
      `[data-font-preset-row="${name}"] [data-font-preset-label]`,
    )
    if (label === null) throw new Error('no label')
    cutOff(label)
    label.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    label.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hintText()).toContain(name)
  })

  it('is as tall as seven rows at any count: seven rows, six gaps, the padding and the border', async () => {
    const many: Record<string, string> = {}
    for (let at = 1; at <= 9; at += 1) {
      const name = `P${String(at)}`
      many[`${MOCK_FONT_PRESETS_FOLDER}/${name}.json`] = presetJson(name)
    }
    // Read the sizes from the classes themselves: a row is h-12 (3rem), the gap gap-2 (0.5rem), the
    // padding p-2 (0.5rem) and the border 1px a side.
    const rem = (cls: string, prefix: string): number => {
      const step = new RegExp(`(?:^|\\s)${prefix}-(\\d+(?:\\.\\d+)?)(?:\\s|$)`).exec(cls)?.[1]
      if (step === undefined) throw new Error(`no ${prefix}-N in "${cls}"`)
      return Number(step) / 4
    }
    const heightOf = (list: HTMLElement | null): RegExpExecArray | null =>
      /(?:^|\s)h-\[calc\((\d+(?:\.\d+)?)rem\+(\d+)px\)\](?:\s|$)/.exec(list?.className ?? '')
    // With the eight built-in presets and with fourteen the box has the same class: it is not a cap.
    const classes: string[] = []
    for (const files of [{}, many]) {
      await mountList(files)
      const list = document.querySelector<HTMLElement>('[data-font-preset-list]')
      const rows = [...document.querySelectorAll<HTMLElement>('[data-font-preset-row]')]
      expect(rows).toHaveLength(Object.keys(files).length + 8)
      classes.push(list?.className ?? '')
      const rowH = rem(rows[0]?.className ?? '', 'h')
      const gap = rem(list?.className ?? '', 'gap')
      const pad = rem(list?.className ?? '', 'p')
      const height = heightOf(list)
      expect(height, 'an h of N rem plus the border').not.toBeNull()
      expect(Number(height?.[1])).toBeCloseTo(7 * rowH + 6 * gap + 2 * pad, 5)
      expect(Number(height?.[2])).toBe(2)
      expect(list?.className).not.toMatch(/(?:^|\s)(?:max-h|min-h)-/)
      // Every row has that height, so the box shows seven and no part of an eighth.
      for (const row of rows) expect(row.className).toContain('h-12')
      // And the outline, 2px thick at a 2px offset, has the padding and the gap to sit in.
      expect(pad * 16).toBeGreaterThanOrEqual(4)
      expect(gap * 16).toBeGreaterThanOrEqual(2 * 4)
    }
    expect(classes[0]).toBe(classes[1])
  })
})

describe('ISC-1251: New preset and Filter are as high, and a built-in has no Show in folder', () => {
  it('gives the button and the field one height', async () => {
    await mountList()
    const filter = document.querySelector<HTMLElement>('[data-font-preset-filter]')
    const button = document.querySelector<HTMLElement>('[data-font-preset-new]')
    const height = (el: HTMLElement | null): string | undefined =>
      /(?:^|\s)(h-\d+(?:\.\d+)?)(?:\s|$)/.exec(el?.className ?? '')?.[1]
    expect(height(filter)).toBe('h-8')
    expect(height(button)).toBe('h-8')
  })

  it("offers Show in folder on a preset of the user's and on no built-in", async () => {
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio') })
    const actionsOf = async (id: string): Promise<string[]> => {
      document
        .querySelector<HTMLElement>(`[data-font-preset-row="${id}"] [data-font-preset-menu]`)
        ?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        )
      await flush()
      const actions = [...document.querySelectorAll<HTMLElement>('[data-font-preset-action]')].map(
        (el) => el.dataset.fontPresetAction ?? '',
      )
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flush()
      return actions
    }
    for (const id of ['system', 'system-mono', 'editorial', 'modern', 'journal']) {
      expect(await actionsOf(id), id).not.toContain('show-folder')
    }
    expect(await actionsOf('Studio')).toContain('show-folder')
  })
})

describe('ISC-1209: the list scrolls inside itself and keeps the active row in view', () => {
  const many: Record<string, string> = {}
  for (let at = 1; at <= 20; at += 1) {
    const name = `P${String(at).padStart(2, '0')}`
    many[`${MOCK_FONT_PRESETS_FOLDER}/${name}.json`] = presetJson(name)
  }
  let unmock: (() => void) | undefined

  afterEach(() => {
    unmock?.()
    unmock = undefined
  })

  const listEl = (): HTMLElement => {
    const list = document.querySelector<HTMLElement>('[data-font-preset-list]')
    if (list === null) throw new Error('no list')
    return list
  }

  it('scrolls inside itself, and the preview card takes the height of the column', async () => {
    await mountList()
    const list = listEl()
    expect(list.className).toContain('overflow-y-auto')
    // The column sets the height of the row; the card is filled from its own edges, so it takes
    // the column's height, whatever it holds.
    const column = document.querySelector('[data-font-preset-list-column]')
    expect(column?.className).not.toMatch(/absolute|relative/)
    const card = document.querySelector<HTMLElement>('[data-font-preset-preview]')
    expect(card?.className).toContain('relative')
    expect(card?.className).toContain('@[56rem]:h-auto')
    expect(card?.firstElementChild?.className).toContain('absolute')
    expect(card?.firstElementChild?.className).toContain('inset-0')
  })

  it('opens on the active row, and follows an applied preset, a filter and a new preset', async () => {
    unmock = mockLayout()
    await mountList({ ...many, [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'P18' } }) })
    // Open: the active row is low in a list of 25.
    expect(listEl().scrollTop).toBeGreaterThan(0)
    expect(listEl().dataset.scrolling).toBeUndefined()
    expect(inView('P18')).toBe(true)

    // Apply: another preset, at the top and then at the bottom.
    settings.fonts.preset = 'system'
    await flush()
    expect(inView('system')).toBe(true)
    settings.fonts.preset = 'P20'
    await flush()
    expect(inView('P20')).toBe(true)

    // Filter: the list is scrolled away from the active row, then narrowed to rows around it.
    settings.fonts.preset = 'P12'
    await flush()
    listEl().scrollTop = 600
    const filter = document.querySelector<HTMLInputElement>('[data-font-preset-filter]')
    if (filter === null) throw new Error('no filter')
    filter.value = 'p1'
    filter.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(inView('P12')).toBe(true)
    // Clear: back to all of them, the active row still in view.
    filter.value = ''
    filter.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(inView('P12')).toBe(true)

    // Create: a preset made with the form arrives and the list holds the active row in view.
    document.querySelector<HTMLButtonElement>('[data-font-preset-new]')?.click()
    await flush()
    const input = document.querySelector<HTMLInputElement>('[data-font-preset-name-input]')
    if (input === null) throw new Error('no name field')
    input.value = 'A first'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    document
      .querySelector('[data-font-preset-form]')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await flush()
    expect(document.querySelector('[data-font-preset-row="A first"]')).not.toBeNull()
    expect(inView(settings.fonts.preset)).toBe(true)
  })
})

describe('ISC-1294 to ISC-1297: the preview title, the Built-in icon, Duplicate and the vertical ellipsis', () => {
  it('ISC-1294: titles the preview "Preset Preview:" followed by the name of the preset in use', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'almanac' } }) })
    const preview = document.querySelector('[data-font-preset-preview]')
    const name = preview?.querySelector('[data-font-preset-preview-name]')
    expect(name?.textContent.trim()).toBe('Almanac')
    expect(name?.parentElement?.textContent.replace(/\s+/g, ' ').trim()).toBe(
      'Preset Preview: Almanac',
    )
  })

  it('ISC-1295: marks a built-in with a grayed icon next to its name, which says Built-in in a tooltip', async () => {
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio') })
    for (const id of ['system', 'journal', 'gazette']) {
      const row = document.querySelector<HTMLElement>(`[data-font-preset-row="${id}"]`)
      const mark = row?.querySelector<HTMLElement>('[data-font-preset-builtin]')
      expect(mark, id).not.toBeNull()
      expect(mark?.getAttribute('role')).toBe('img')
      expect(mark?.getAttribute('aria-label')).toBe('Built-in')
      expect(mark?.className).toContain('text-muted-foreground')
      expect(mark?.querySelector('svg')).not.toBeNull()
      // The icon is the next thing after the name, and there is no text badge any more.
      expect(mark?.previousElementSibling?.matches('[data-font-preset-label]'), id).toBe(true)
      expect(mark?.textContent.trim()).toBe('')
    }
    expect(
      document.querySelector('[data-font-preset-row="Studio"] [data-font-preset-builtin]'),
    ).toBeNull()
    const mark = document.querySelector<HTMLElement>(
      '[data-font-preset-row="modern"] [data-font-preset-builtin]',
    )
    if (mark === null) throw new Error('no mark')
    mark.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    mark.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }))
    await flush()
    expect(hintTextOf()).toContain('Built-in')
    expect(document.querySelector('[data-font-preset-list] [title]')).toBeNull()
  })

  it('ISC-1296: a built-in has a Duplicate icon button, and a custom preset a menu with a vertical ellipsis', async () => {
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio') })
    const duplicate = document.querySelector<HTMLElement>(
      '[data-font-preset-row="editorial"] [data-font-preset-duplicate]',
    )
    expect(duplicate?.getAttribute('aria-label')).toBe('Duplicate Editorial')
    expect(duplicate?.querySelector('svg.lucide-copy')).not.toBeNull()
    // It says Duplicate in a tooltip, as the copy icon of a theme card does.
    duplicate?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    duplicate?.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }),
    )
    await flush()
    expect(hintTextOf()).toContain('Duplicate')
    expect(
      document.querySelector('[data-font-preset-row="editorial"] [data-font-preset-menu]'),
    ).toBeNull()
    const menu = document.querySelector<HTMLElement>(
      '[data-font-preset-row="Studio"] [data-font-preset-menu]',
    )
    expect(menu?.querySelector('svg.lucide-ellipsis-vertical')).not.toBeNull()
    expect(menu?.querySelector('svg.lucide-ellipsis')).toBeNull()
    expect(
      document.querySelector('[data-font-preset-row="Studio"] [data-font-preset-duplicate]'),
    ).toBeNull()
  })

  it('ISC-1297: Enter or Space pressed on the Duplicate button does not apply the row', async () => {
    await mountList()
    const button = document.querySelector<HTMLElement>(
      '[data-font-preset-row="gazette"] [data-font-preset-duplicate]',
    )
    if (button === null) throw new Error('no button')
    for (const key of ['Enter', ' ']) {
      button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      await nextTick()
    }
    expect(selected).toEqual([])
  })

  it('a click on the row in use still applies it, which drops the overrides', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'editorial' } }) })
    document.querySelector<HTMLElement>('[data-font-preset-row="editorial"]')?.click()
    await nextTick()
    expect(selected).toEqual(['editorial'])
  })

  it('ISC-1297: the Duplicate button of a built-in opens the duplicate form named after it', async () => {
    await mountList()
    document
      .querySelector<HTMLElement>('[data-font-preset-row="gazette"] [data-font-preset-duplicate]')
      ?.click()
    await flush()
    const input = document.querySelector<HTMLInputElement>('[data-font-preset-name-input]')
    expect(input).not.toBeNull()
    expect(input?.value).toContain('Gazette')
    expect(selected).toEqual([])
  })
})

function hintTextOf(): string {
  return [...document.querySelectorAll('[data-hover-hint]')][0]?.textContent.trim() ?? ''
}

describe("ISC-1298 to ISC-1301: presets in name order, and the menu of a user's preset", () => {
  it("ISC-1298: lists every preset, built-in and user's, in alphabetical order of the name", async () => {
    await mountList({
      [`${MOCK_FONT_PRESETS_FOLDER}/Atelier.json`]: presetJson('Atelier'),
      [`${MOCK_FONT_PRESETS_FOLDER}/zeta.json`]: presetJson('zeta'),
      [`${MOCK_FONT_PRESETS_FOLDER}/Modern Two.json`]: presetJson('Modern Two'),
    })
    const labels = [
      ...document.querySelectorAll('[data-font-preset-row] [data-font-preset-label]'),
    ].map((el) => el.textContent.trim())
    expect(labels).toEqual([
      'Almanac',
      'Atelier',
      'Blueprint',
      'Editorial',
      'Gazette',
      'Journal',
      'Modern',
      'Modern Two',
      'System',
      'System Monospace',
      'zeta',
    ])
  })

  it('ISC-1299 and ISC-1301: calls the folder item Show in folder, and gives every item an icon', async () => {
    await mountList({ [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio') })
    document
      .querySelector<HTMLElement>('[data-font-preset-row="Studio"] [data-font-preset-menu]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    await flush()
    const items = [...document.querySelectorAll<HTMLElement>('[data-font-preset-action]')]
    expect(items.map((el) => el.textContent.trim())).toEqual([
      'Duplicate…',
      'Rename…',
      'Show in folder',
      'Delete',
    ])
    const icons = items.map((el) => el.querySelector('svg')?.getAttribute('class') ?? '')
    expect(icons[0]).toContain('lucide-copy')
    expect(icons[1]).toContain('lucide-pencil')
    expect(icons[2]).toContain('lucide-folder-open')
    expect(icons[3]).toContain('lucide-trash')
    // Delete follows a separator, as the theme card menu has it.
    const sep = document.querySelector('[role="separator"]')
    expect(sep?.nextElementSibling).toBe(items[3])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
  })

  it('ISC-1301: Update from current has the refresh icon', async () => {
    await mountList(
      {
        [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio'),
        [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'Studio' } }),
      },
      { customized: true },
    )
    document
      .querySelector<HTMLElement>('[data-font-preset-row="Studio"] [data-font-preset-menu]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
    await flush()
    const update = document.querySelector('[data-font-preset-action="update"]')
    expect(update?.querySelector('svg')?.getAttribute('class')).toContain('lucide-refresh-cw')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
  })

  it('ISC-1440: Preset Preview inside FontPresetList reflects live font overrides and density', async () => {
    await mountList({ [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'editorial' } }) })
    const specimen = document.querySelector<HTMLElement>('[data-font-preset-specimen]')
    const code = document.querySelector<HTMLElement>('[data-font-preset-code-block]')
    expect(specimen?.style.fontSize).toBe('18px')

    settings.fonts.size = 20
    settings.fonts.codeSize = 16
    settings.fonts.body = 'Georgia'
    await nextTick()
    expect(specimen?.style.fontSize).toBe('20px')
    expect(code?.style.fontSize).toBe('16px')
    expect(specimen?.style.fontFamily).toContain('Georgia')

    settings.fonts.density = 'compact'
    await nextTick()
    expect(specimen?.style.fontSize).toBe('17px')
    expect(code?.style.fontSize).toBe('14px')
  })
})
