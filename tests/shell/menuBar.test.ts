// @vitest-environment jsdom
/**
 * The compact menu bar (P9.3-T51): the title bar swaps its sidebar button and file name for the
 * eight menus while one is open, and every way in and out of it leaves the focus where it belongs.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { buildMenuBar, findMenuItem, MENU_LAYOUT } from '@/shell/menuModel'
import { ALT_MENUS, FIRST_MENU, menuOpen, openMenuName, toggleMenu } from '@/shell/menuState'
import TitleBar from '@/shell/TitleBar.vue'
import { clearCommands, runCommand } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'
import { editorFocusRequest } from '@/workbench/focus'
import { resetWorkbench } from '@/workbench/store'
import '../helpers/tooltips'

let mounted: { app: App; root: HTMLElement } | undefined
/** The shell makes the model again each time the bar opens; a test bumps this to do the same. */
const stamp = ref(0)
let removeCommands: (() => void) | undefined
const picked: string[] = []

beforeEach(() => {
  // jsdom has no layout; the menu's popper and the editor's mouse handling ask for boxes.
  Element.prototype.scrollIntoView = () => undefined
  removeCommands = registerDefaultCommands()
  showSidebar('folders')
  picked.length = 0
})

afterEach(() => {
  openMenuName.value = ''
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  removeCommands?.()
  clearCommands()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  setHost(undefined)
})

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountBar(): Promise<HTMLElement> {
  setHost(createMockHost({ files: { '/w/a.md': 'a' } }))
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(TooltipProvider, { delayDuration: 0 }, () => {
        void stamp.value
        return h(TitleBar, {
          menus: buildMenuBar('other'),
          onMenuSelect: (id: string) => picked.push(id),
        })
      }),
  })
  app.mount(root)
  mounted = { app, root }
  await settle()
  return root
}

const hamburger = (): HTMLElement => {
  const button = document.querySelector<HTMLElement>('[data-menu-button]')
  if (button === null) throw new Error('no menu button')
  return button
}
const triggers = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-menu-trigger]'),
]
const content = (): HTMLElement | null => document.querySelector('[data-menu-content]')

describe('ISC-1361: the bar replaces the sidebar button and the file name', () => {
  it('is not drawn while closed, and the title bar keeps its sidebar button and file name', async () => {
    const root = await mountBar()
    expect(menuOpen.value).toBe(false)
    expect(triggers()).toHaveLength(0)
    expect(root.querySelector('[data-title-file]')).not.toBeNull()
    expect(root.querySelector('[aria-label="Menu"]')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('shows the eight menus with File open and the hamburger pressed after a click', async () => {
    const root = await mountBar()
    hamburger().click()
    await settle()
    expect(menuOpen.value).toBe(true)
    expect(openMenuName.value).toBe(FIRST_MENU)
    expect(triggers().map((trigger) => trigger.textContent.trim())).toEqual([
      'File',
      'Edit',
      'Find',
      'View',
      'Go',
      'Format',
      'Tools',
      'Help',
    ])
    expect(root.querySelector('[data-title-file]')).toBeNull()
    expect(hamburger().getAttribute('aria-pressed')).toBe('true')
    expect(content()).not.toBeNull()
  })
})

function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

/** The text of the open menu's rows, shortcuts removed so only the label is left. */
const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-menu-content] [role^="menuitem"]'),
]
const labelOf = (row: Element): string =>
  row.querySelector('[data-menu-label]')?.textContent.trim() ?? row.textContent.trim()
const row = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-menu-item="${id}"]`)
  if (found === null) throw new Error(`no menu row ${id}`)
  return found
}

describe('ISC-1362: every way out closes the bar and the title bar comes back', () => {
  it('Escape closes the menu', async () => {
    const root = await mountBar()
    hamburger().click()
    await settle()
    const target = content() ?? document.body
    press(target, 'Escape')
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(triggers()).toHaveLength(0)
    expect(root.querySelector('[data-title-file]')).not.toBeNull()
  })

  it('a click on the hamburger closes it, and does not open it again', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    hamburger().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    // The menu takes the press for a click away and closes itself before the click arrives.
    openMenuName.value = ''
    await settle()
    hamburger().click()
    await settle()
    expect(menuOpen.value).toBe(false)
  })

  it('a pick runs its command and closes the bar', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    row('file.new').click()
    await settle()
    expect(picked).toEqual(['file.new'])
    expect(menuOpen.value).toBe(false)
  })

  it('a click away from the menu closes it', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    document.body.click()
    await settle()
    expect(menuOpen.value).toBe(false)
  })
})

describe('ISC-1363: Left and Right go through the menus and wrap', () => {
  it('Right from File opens Edit, and Left from File wraps to Help', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    press(content() ?? document.body, 'ArrowRight')
    await settle()
    expect(openMenuName.value).toBe('Edit')
    press(content() ?? document.body, 'ArrowLeft')
    await settle()
    expect(openMenuName.value).toBe('File')
    press(content() ?? document.body, 'ArrowLeft')
    await settle()
    expect(openMenuName.value).toBe('Help')
    press(content() ?? document.body, 'ArrowRight')
    await settle()
    expect(openMenuName.value).toBe('File')
  })

  it('never passes through no menu on the way, so the bar does not flicker away', async () => {
    await mountBar()
    const seen: string[] = []
    hamburger().click()
    await settle()
    const { watch } = await import('vue')
    const stop = watch(openMenuName, (name) => seen.push(name), { flush: 'sync' })
    press(content() ?? document.body, 'ArrowRight')
    await settle()
    press(content() ?? document.body, 'ArrowLeft')
    await settle()
    stop()
    expect(seen).not.toContain('')
  })
})

describe('ISC-1363: Down, Enter and the submenus by key', () => {
  it('Down moves to the first item and Enter runs it', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    press(content() ?? document.body, 'ArrowDown')
    await settle()
    expect(document.activeElement).toBe(row('file.new'))
    press(row('file.new'), 'ArrowDown')
    await settle()
    expect(document.activeElement).toBe(row('file.open'))
    press(row('file.open'), 'Enter')
    await settle()
    expect(picked).toEqual(['file.open'])
    expect(menuOpen.value).toBe(false)
  })

  it('Right on Rendering opens its submenu and Left closes it, with View still open', async () => {
    await mountBar()
    openMenuName.value = 'View'
    await settle()
    const sub = document.querySelector<HTMLElement>('[data-menu-sub="Rendering"]')
    expect(sub).not.toBeNull()
    sub?.focus()
    press(sub ?? document.body, 'ArrowRight')
    await settle()
    expect(document.querySelectorAll('[data-menu-content]')).toHaveLength(2)
    const inside = document.querySelector<HTMLElement>('[data-menu-item="view.toggleMath"]')
    expect(inside).not.toBeNull()
    press(inside ?? document.body, 'ArrowLeft')
    await settle()
    expect(document.querySelectorAll('[data-menu-content]')).toHaveLength(1)
    expect(openMenuName.value).toBe('View')
  })
})

describe('ISC-1364: letters pick items', () => {
  it('shows the first letter of each label underlined', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    const marks = [...document.querySelectorAll('[data-menu-content] [data-mnemonic]')]
    expect(marks.length).toBeGreaterThan(5)
    expect(marks.every((mark) => mark.textContent.length === 1)).toBe(true)
    expect(labelOf(row('file.new'))).toContain('New File')
  })

  it('shows them as well when a key opened the bar', async () => {
    await mountBar()
    toggleMenu()
    await settle()
    const marks = [...document.querySelectorAll('[data-menu-content] [data-mnemonic]')]
    expect(marks.length).toBeGreaterThan(5)
    expect(marks.every((mark) => mark.textContent.length === 1)).toBe(true)
  })

  it('a letter runs the item it names, and closes the bar', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    const event = press(content() ?? document.body, 'n')
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(picked).toEqual(['file.new'])
    expect(menuOpen.value).toBe(false)
  })

  it('a letter no item has does nothing, and does not move the focus by typeahead', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    const before = document.activeElement
    press(content() ?? document.body, 'q')
    await settle()
    expect(picked).toEqual([])
    expect(menuOpen.value).toBe(true)
    expect(document.activeElement).toBe(before)
  })

  it('a letter that names a submenu opens it', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    press(content() ?? document.body, 'r')
    await settle()
    expect(document.querySelectorAll('[data-menu-content]').length).toBeGreaterThan(1)
  })
})

describe('ISC-1364: Alt with a letter opens a menu, even with the bar hidden', () => {
  it('Alt+V opens View and Alt+O opens Format', async () => {
    const { installKeybindings } = await import('@/workbench/keyboard')
    const remove = installKeybindings(window, 'other')
    try {
      await mountBar()
      const event = new KeyboardEvent('keydown', {
        key: 'v',
        code: 'KeyV',
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
      document.body.dispatchEvent(event)
      await settle()
      expect(event.defaultPrevented).toBe(true)
      expect(openMenuName.value).toBe('View')
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'o',
          code: 'KeyO',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
      await settle()
      expect(openMenuName.value).toBe('Format')
    } finally {
      remove()
    }
  })

  it('Alt+Q, Ctrl+Alt+E and a lone Alt open nothing and are left alone', async () => {
    const { installKeybindings } = await import('@/workbench/keyboard')
    const remove = installKeybindings(window, 'other')
    try {
      await mountBar()
      const presses: KeyboardEventInit[] = [
        { key: 'q', code: 'KeyQ', altKey: true },
        { key: 'e', code: 'KeyE', altKey: true, ctrlKey: true },
        { key: 'Alt', code: 'AltLeft', altKey: true },
      ]
      for (const init of presses) {
        const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
        document.body.dispatchEvent(event)
        expect(event.defaultPrevented).toBe(false)
      }
      expect(menuOpen.value).toBe(false)
    } finally {
      remove()
    }
  })
})

describe('ISC-1365: what the rows look like', () => {
  it('draws a check on Word Wrap and none on Minimap, with shortcuts on the right', async () => {
    await mountBar()
    openMenuName.value = 'View'
    await settle()
    const state = (id: string): string | null => row(id).getAttribute('aria-checked')
    const model = (id: string): boolean | undefined =>
      findMenuItem(buildMenuBar('other'), id)?.checked
    expect(model('view.toggleWordWrap')).toBeDefined()
    for (const id of ['view.toggleWordWrap', 'view.toggleMinimap']) {
      expect(row(id).getAttribute('role')).toBe('menuitemcheckbox')
      expect(state(id)).toBe(model(id) === true ? 'true' : 'false')
    }
    expect(rows().length).toBeGreaterThan(10)
  })

  it('draws the checkmark on a toggle that is on and none on one that is off', async () => {
    await mountBar()
    const model = (id: string): boolean | undefined =>
      findMenuItem(buildMenuBar('other'), id)?.checked
    expect(model(COMMAND_IDS.toggleMinimap)).toBe(true)
    await runCommand(COMMAND_IDS.toggleMinimap)
    expect(model(COMMAND_IDS.toggleMinimap)).toBe(false)
    stamp.value += 1
    openMenuName.value = 'View'
    await settle()
    const wrap = row(COMMAND_IDS.toggleWordWrap)
    const minimap = row(COMMAND_IDS.toggleMinimap)
    expect(wrap.getAttribute('aria-checked')).toBe('true')
    expect(wrap.querySelector('svg')).not.toBeNull()
    expect(minimap.getAttribute('aria-checked')).toBe('false')
    expect(minimap.querySelector('svg')).toBeNull()
  })
})

describe('ISC-1366: the old dropdown is gone', () => {
  it('has no On or Off text on any row, and the menu button holds no dropdown', async () => {
    await mountBar()
    openMenuName.value = 'View'
    await settle()
    const texts = rows().map((item) => item.textContent.trim())
    expect(texts.some((text) => /\b(On|Off)$/.test(text))).toBe(false)
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/shell/TitleBarMenu.vue', 'utf8')
    expect(source).not.toMatch(/DropdownMenu|MenubarContent|v-for/)
  })
})

describe('ISC-1041: where the focus goes when the menu closes', () => {
  it('after a key opened it, back to what had it', async () => {
    await mountBar()
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    toggleMenu()
    await settle()
    expect(menuOpen.value).toBe(true)
    press(content() ?? document.body, 'Escape')
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.activeElement).toBe(field)
  })

  it('after the mouse opened it, not on the menu button that is about to go', async () => {
    await mountBar()
    hamburger().focus()
    hamburger().click()
    await settle()
    press(content() ?? document.body, 'Escape')
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.activeElement).not.toBe(hamburger())
  })
})

describe('a menu switch is not a close', () => {
  it('leaves the focus alone when Right moves to the next menu, and places it when the bar goes', async () => {
    await mountBar()
    hamburger().click()
    await settle()
    const asked = editorFocusRequest.value
    press(content() ?? document.body, 'ArrowRight')
    await settle()
    expect(openMenuName.value).toBe('Edit')
    expect(editorFocusRequest.value).toBe(asked)
    press(content() ?? document.body, 'Escape')
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(editorFocusRequest.value).toBeGreaterThan(asked)
  })
})

describe('a pointer that rests under the bar when a key opens it', () => {
  const enter = (name: string): void => {
    const trigger = triggers().find((item) => item.textContent.trim() === name)
    trigger?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
    trigger?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
  }

  it('does not pick the menu beneath it, but hovering later does', async () => {
    await mountBar()
    toggleMenu()
    await settle()
    expect(openMenuName.value).toBe('File')
    enter('Format')
    await settle()
    expect(openMenuName.value).toBe('File')
    await new Promise((resolve) => setTimeout(resolve, 300))
    enter('Format')
    await settle()
    expect(openMenuName.value).toBe('Format')
  })
})

describe('ISC-1379: the menus appear and go away with no animation', () => {
  const MOTION = /(?:^|\s|:)(?:animate-|fade-|zoom-|slide-|duration-|transition)/

  it('has no motion class on a menu or on a submenu', async () => {
    await mountBar()
    openMenuName.value = 'View'
    await settle()
    const sub = document.querySelector<HTMLElement>('[data-menu-sub="Rendering"]')
    sub?.focus()
    press(sub ?? document.body, 'ArrowRight')
    await settle()
    const contents = [...document.querySelectorAll('[data-menu-content]')]
    expect(contents).toHaveLength(2)
    for (const content of contents) {
      expect(content.getAttribute('class') ?? '').not.toMatch(MOTION)
    }
  })

  it('shows the next menu in the first render after the old one is gone', async () => {
    await mountBar()
    openMenuName.value = 'File'
    await settle()
    expect(document.querySelectorAll('[data-menu-content]')).toHaveLength(1)
    openMenuName.value = 'Edit'
    await settle()
    const contents = [...document.querySelectorAll('[data-menu-content]')]
    expect(contents).toHaveLength(1)
    expect(contents[0]?.getAttribute('data-state')).toBe('open')
    expect(document.querySelector('[data-menu-item="edit.undo"]')).not.toBeNull()
  })
})

describe('the Alt letters and the menus agree', () => {
  it('name every menu once, by the letter underlined in its title', () => {
    const bar = buildMenuBar('other')
    expect(ALT_MENUS.map((menu) => menu.label)).toEqual(MENU_LAYOUT.map((menu) => menu.label))
    expect(ALT_MENUS.map((menu) => menu.letter)).toEqual(
      bar.map((menu) => menu.mnemonic.letter.toLowerCase()),
    )
    expect(new Set(ALT_MENUS.map((menu) => menu.letter)).size).toBe(ALT_MENUS.length)
  })
})

describe('ISC-1378: the hint of a recent item shows one kind of separator', () => {
  it('shows the whole Windows path with backslashes only in the tooltip', async () => {
    const { recentLists } = await import('@/documents/recent')
    recentLists.value = { files: [], folders: ['D:\\develop\\obsidian-vault'] }
    await mountBar()
    toggleMenu()
    await settle()
    const sub = document.querySelector<HTMLElement>('[data-menu-sub="Open Recent"]')
    if (sub === null) throw new Error('no Open Recent submenu')
    sub.focus()
    press(sub, 'ArrowRight')
    await settle()
    // A backslash in an attribute selector is an escape, so the row is found by comparing.
    const recent = [...document.querySelectorAll<HTMLElement>('[data-menu-item]')].find(
      (item) => item.dataset.menuItem === 'recent.folder:D:\\develop\\obsidian-vault',
    )
    if (recent === undefined) throw new Error('no recent folder row')
    recent.focus()
    recent.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
    await settle()
    const tip = document.querySelector('[role="tooltip"]')
    expect(tip?.textContent.trim()).toBe('D:\\develop\\obsidian-vault')
    expect(tip?.textContent).not.toContain('/')
    recentLists.value = { files: [], folders: [] }
  })
})
