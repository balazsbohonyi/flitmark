// @vitest-environment jsdom
/**
 * The menu bar in the whole shell (P9.3-T51): every way of opening it looks at what it shows
 * again, and a window that loses the focus takes the bar away.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { recentLists } from '@/documents/recent'
import { settings } from '@/lib/settings'
import { resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import AppShell from '@/shell/AppShell.vue'
import { menuOpen, openMenuByAlt, openMenuName, toggleMenu } from '@/shell/menuState'
import { editorFocusRequest } from '@/workbench/focus'
import { resetWorkbench } from '@/workbench/store'

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  Element.prototype.scrollIntoView = () => undefined
})

let mounted: { app: App; root: HTMLElement } | undefined
let host: MockHost

afterEach(() => {
  settings.ui.menuBar = 'compact'
  openMenuName.value = ''
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  resetDocuments()
  resetWorkbench()
  recentLists.value = { files: [], folders: [] }
  setHost(undefined)
})

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountShell(): Promise<void> {
  host = createMockHost({ files: { '/w/a.md': 'a' } })
  setHost(host)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(TooltipProvider, null, () => h(AppShell)) })
  app.mount(root)
  mounted = { app, root }
  await settle()
}

describe('ISC-1362: the window losing the focus closes the bar', () => {
  it('closes an open menu on blur', async () => {
    await mountShell()
    toggleMenu()
    await settle()
    expect(menuOpen.value).toBe(true)
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(8)
    window.dispatchEvent(new Event('blur'))
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(0)
  })
})

describe('the menus are looked at again on every way in', () => {
  it.each([
    ['the shortcut for the menu', () => toggleMenu()],
    ['Alt with a letter', () => openMenuByAlt('File')],
  ])('reads the recent lists once, after %s', async (_name, open) => {
    await mountShell()
    host.recent.files.push('/w/a.md')
    expect(recentLists.value.files).toEqual([])
    open()
    await settle()
    expect(recentLists.value.files).toEqual(['/w/a.md'])
  })
})

const expanded = (): string[] =>
  [...document.querySelectorAll('[data-menu-trigger][aria-expanded="true"]')].map((trigger) =>
    trigger.textContent.trim(),
  )

describe('ISC-1370: the menu bar that is always visible', () => {
  it('is a row under the title bar, above the sidebar and the panes, with no hamburger', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    const row = document.querySelector('[data-menu-row]')
    expect(row).not.toBeNull()
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(8)
    expect(document.querySelector('[data-menu-button]')).toBeNull()
    const header = document.querySelector('header')
    const below = document.querySelector('main')
    expect(header?.compareDocumentPosition(row as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(row?.compareDocumentPosition(below as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(row?.contains(below)).toBe(false)
    expect(document.querySelector('[data-sidebar-toggle]')).not.toBeNull()
    expect(document.querySelector('[data-title-file]')).not.toBeNull()
    expect(expanded()).toEqual([])
  })

  it('ISC-1381: is in the popover color, and the title bar stays in its own', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    const row = document.querySelector('[data-menu-row]')
    expect(row?.classList.contains('bg-popover')).toBe(true)
    expect(row?.classList.contains('text-popover-foreground')).toBe(true)
    expect(row?.classList.contains('bg-titlebar')).toBe(false)
    expect(document.querySelector('header')?.classList.contains('bg-titlebar')).toBe(true)
  })

  it('ISC-1381: the compact bar keeps the title bar color', async () => {
    settings.ui.menuBar = 'compact'
    await mountShell()
    expect(document.querySelector('[data-menu-row]')).toBeNull()
    expect(document.querySelector('header')?.classList.contains('bg-titlebar')).toBe(true)
  })

  it('opens File with Ctrl+. and Go with Alt+G, and Escape puts the menu away but not the row', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    toggleMenu()
    await settle()
    expect(expanded()).toEqual(['File'])
    expect(document.querySelector('[data-sidebar-toggle]')).not.toBeNull()
    expect(document.querySelector('[data-title-file]')).not.toBeNull()
    openMenuByAlt('Go')
    await settle()
    expect(expanded()).toEqual(['Go'])
    const content = document.querySelector('[data-menu-content]')
    content?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(expanded()).toEqual([])
    expect(document.querySelector('[data-menu-row]')).not.toBeNull()
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(8)
  })

  it('opens a menu on a press of its name, and the editor gets the focus when it closes', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    // A key opened a menu from a field before, so the row must say this one was opened by the pointer.
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    toggleMenu()
    await settle()
    openMenuName.value = ''
    await settle()
    const edit = [...document.querySelectorAll<HTMLElement>('[data-menu-trigger]')].find(
      (trigger) => trigger.textContent.trim() === 'Edit',
    )
    edit?.dispatchEvent(
      new PointerEvent('pointerdown', {
        button: 0,
        ctrlKey: false,
        bubbles: true,
        cancelable: true,
      }),
    )
    await settle()
    expect(expanded()).toEqual(['Edit'])
    const asked = editorFocusRequest.value
    document
      .querySelector('[data-menu-content]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(editorFocusRequest.value).toBeGreaterThan(asked)
    expect(document.activeElement).not.toBe(field)
  })

  it('opens a menu on a key at its name, and gives the focus back to that name when it closes', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    const edit = [...document.querySelectorAll<HTMLElement>('[data-menu-trigger]')].find(
      (trigger) => trigger.textContent.trim() === 'Edit',
    )
    edit?.focus()
    edit?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
    )
    await settle()
    expect(expanded()).toEqual(['Edit'])
    const asked = editorFocusRequest.value
    document
      .querySelector('[data-menu-content]')
      ?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.activeElement).toBe(edit)
    expect(editorFocusRequest.value).toBe(asked)
  })

  it('moves with the setting: an open menu is put away, and compact brings the button back', async () => {
    await mountShell()
    expect(document.querySelector('[data-menu-row]')).toBeNull()
    expect(document.querySelector('[data-menu-button]')).not.toBeNull()
    settings.ui.menuBar = 'visible'
    await settle()
    expect(document.querySelector('[data-menu-row]')).not.toBeNull()
    expect(document.querySelector('[data-menu-button]')).toBeNull()
    toggleMenu()
    await settle()
    expect(expanded()).toEqual(['File'])
    settings.ui.menuBar = 'compact'
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.querySelector('[data-menu-row]')).toBeNull()
    expect(document.querySelector('[data-menu-button]')).not.toBeNull()
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(0)
  })
})
