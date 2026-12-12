// @vitest-environment jsdom
/**
 * The font preset list and its preview (P9.1-T40, ISC-732 and ISC-733; P9.3-T5, ISC-1205 to
 * ISC-1209): filter box, a list that scrolls inside itself, Built-in badges, contextual Update /
 * Save as new / New toolbar, the row's ellipsis menu (Duplicate, Reset overrides, Update from
 * current, inline Rename, confirmed Delete) without applying the row, the preview of the active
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
      h(TooltipProvider, {}, () =>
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

describe('ISC-732: filter, scrollable list, Built-in badges and toolbar', () => {
  it('renders a capped scrollable list, Built-in badges on built-ins only, and filters by name or font', async () => {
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
    expect(grid?.className).toContain('max-h-')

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
  it('clicking the ellipsis trigger does not emit select', async () => {
    await mountList()
    const trigger = document.querySelector<HTMLButtonElement>(
      '[data-font-preset-row="editorial"] [data-font-preset-menu]',
    )
    expect(trigger).not.toBeNull()
    trigger?.click()
    await nextTick()
    expect(selected).toEqual([])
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
    expect(customActions).toEqual(['update', 'duplicate', 'rename', 'open-folder', 'delete'])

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
  it('is the same list and preview with the five built-ins as with a dozen more, and has no grid of cards', async () => {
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
    expect(document.querySelectorAll('[data-font-preset-row]').length).toBe(17)
    expect([layoutOf(), listOf()]).toEqual(few)
    expect(document.querySelector('[data-font-presets]')?.outerHTML).not.toMatch(/grid-cols-3/)
  })
})

describe('ISC-1205: the list and the preview are two columns, stacked when narrow', () => {
  it('lays them out in a container-query grid: a list of at least 300px and the preview, one column below 640px', async () => {
    await mountList()
    const layout = document.querySelector<HTMLElement>('[data-font-presets-layout]')
    expect(layout?.className).toContain('grid-cols-1')
    expect(layout?.className).toContain('@[40rem]:grid-cols-[minmax(18.75rem,2fr)_minmax(0,3fr)]')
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
    expect(preview?.querySelector('[data-font-preset-meta]')?.textContent).toContain(
      'Montserrat · Lora · JetBrains Mono',
    )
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

describe('ISC-1206: a row is the name, a Built-in badge and a menu; the active row is selected', () => {
  it('shows each, with the actions the card menu had, and marks only the active row', async () => {
    await mountList({
      [`${MOCK_FONT_PRESETS_FOLDER}/Studio.json`]: presetJson('Studio'),
      [MOCK_SETTINGS_FILE]: JSON.stringify({ fonts: { preset: 'modern' } }),
    })
    const rows = [...document.querySelectorAll<HTMLElement>('[data-font-preset-row]')]
    expect(
      rows.map((row) => row.querySelector('[data-font-preset-label]')?.textContent.trim()),
    ).toEqual(['System', 'System Monospace', 'Editorial', 'Modern', 'Journal', 'Studio'])
    for (const row of rows) {
      const builtIn = row.querySelector('[data-font-preset-builtin]') !== null
      expect(builtIn, row.dataset.fontPresetRow).toBe(row.dataset.fontPresetRow !== 'Studio')
      expect(row.querySelector('[data-font-preset-menu]'), row.dataset.fontPresetRow).not.toBeNull()
    }
    const active = rows.filter((row) => row.dataset.active === 'true')
    expect(active.map((row) => row.dataset.fontPresetRow)).toEqual(['modern'])
    expect(active[0]?.className).toContain('bg-accent')
    expect(active[0]?.getAttribute('aria-checked')).toBe('true')
    for (const row of rows.filter((other) => other !== active[0])) {
      expect(row.className, row.dataset.fontPresetRow).not.toMatch(/(?:^|\s)bg-accent(?:\s|$)/)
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
    expect(await open('journal')).toEqual(['duplicate', 'open-folder'])
    // Open folder shows the font-presets folder, from a built-in row as well as from a custom one.
    const trigger = document.querySelector<HTMLElement>(
      '[data-font-preset-row="journal"] [data-font-preset-menu]',
    )
    trigger?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await flush()
    document.querySelector<HTMLElement>('[data-font-preset-action="open-folder"]')?.click()
    await flush()
    expect(host.openedFolders).toContain(MOCK_FONT_PRESETS_FOLDER)
    expect(await open('Studio')).toEqual(['duplicate', 'rename', 'open-folder', 'delete'])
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
    // The menu on a row is not the row: it applies nothing.
    row('modern').querySelector<HTMLElement>('[data-font-preset-menu]')?.click()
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

  it('is as tall as the preview and scrolls inside itself', async () => {
    await mountList()
    const list = listEl()
    expect(list.className).toContain('overflow-y-auto')
    expect(list.className).toContain('min-h-0')
    // In the wide layout the column takes the height of the preview's row, not of its own rows.
    const inner = list.parentElement
    expect(inner?.className).toContain('@[40rem]:absolute')
    expect(inner?.className).toContain('@[40rem]:inset-0')
    expect(inner?.parentElement?.className).toContain('relative')
    expect(list.className).toContain('@[40rem]:max-h-none')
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
