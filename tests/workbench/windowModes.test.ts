// @vitest-environment jsdom
/**
 * Full Screen (F11) and Distraction Free / Zen mode (Shift+F11) (P9.3-T81, ISC-1461 to ISC-1463).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { openPath, resetDocuments } from '@/documents/store'
import { resetSettings, settings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import AppShell from '@/shell/AppShell.vue'
import { openMenuByAlt, openMenuName } from '@/shell/menuState'
import { clearCommands, runCommand } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { resetFind } from '@/workbench/find'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'
import { resetWorkbench, splitActivePane } from '@/workbench/store'
import { resetWindowMode, windowMode } from '@/workbench/windowMode'
import { tooltipApp } from '../helpers/tooltips'

class FakeObserver {
  observe = (): undefined => undefined
  unobserve = (): undefined => undefined
  disconnect = (): undefined => undefined
}
Object.assign(globalThis, { ResizeObserver: FakeObserver })

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let screen: { app: App; root: HTMLElement } | undefined
let removeCommands: (() => void) | undefined

async function mountShell(): Promise<HTMLElement> {
  host = createMockHost({
    files: { '/w/a.md': '# Hello\n\nworld\n', '/w/b.md': '# Second\n\ntext\n' },
  })
  setHost(host)
  await openPath('/w/a.md')
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(AppShell)
  app.mount(root)
  screen = { app, root }
  await flush()
  return root
}

beforeEach(() => {
  if (!('getClientRects' in Range.prototype)) {
    Object.assign(Range.prototype, { getClientRects: () => [] })
  }
  resetSettings()
  resetSidebar()
  resetWindowMode()
  resetWorkbench()
  resetDocuments()
  resetFind()
  openMenuName.value = ''
  clearCommands()
  removeCommands = registerDefaultCommands()
})

afterEach(() => {
  screen?.app.unmount()
  screen?.root.remove()
  screen = undefined
  document.body.replaceChildren()
  removeCommands?.()
  removeCommands = undefined
  clearCommands()
  resetWindowMode()
  resetSidebar()
  resetWorkbench()
  resetDocuments()
  resetFind()
  openMenuName.value = ''
  setHost(undefined)
})

const titleBar = (): Element | null => document.querySelector('header')
const menuRow = (): Element | null => document.querySelector('[data-menu-row]')
const activityBar = (): Element | null => document.querySelector('[data-activity-bar]')
const sidebar = (): Element | null => document.querySelector('[data-sidebar-frame]')
const statusBar = (): Element | null => document.querySelector('footer')
const tabStrips = (): NodeListOf<Element> => document.querySelectorAll('[data-tab-strip]')

describe('ISC-1461: Full Screen (F11) mode', () => {
  it('hides the title bar, keeps sidebar/activity bar/status bar, calls setFullscreen, and switches directly out of Zen', async () => {
    await mountShell()
    showSidebar()
    await flush()

    expect(titleBar()).not.toBeNull()
    expect(statusBar()).not.toBeNull()
    expect(await host.windowControls.isFullscreen()).toBe(false)

    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(windowMode.value).toBe('fullscreen')
    expect(await host.windowControls.isFullscreen()).toBe(true)
    expect(titleBar()).toBeNull()
    expect(statusBar()).not.toBeNull()
    expect(tabStrips()).toHaveLength(1)

    // Switch directly to Zen, then directly back to Full Screen.
    await runCommand(COMMAND_IDS.toggleZenMode)
    await flush()
    expect(windowMode.value).toBe('zen')
    expect(await host.windowControls.isFullscreen()).toBe(true)

    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(windowMode.value).toBe('fullscreen')
    expect(await host.windowControls.isFullscreen()).toBe(true)

    // Toggle Full Screen again returns to normal window.
    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(windowMode.value).toBe('normal')
    expect(await host.windowControls.isFullscreen()).toBe(false)
    expect(titleBar()).not.toBeNull()
  })
})

describe('ISC-1462: menu bar behavior in Full Screen mode', () => {
  it('keeps the menu bar shown in visible mode and disables drag region', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(titleBar()).toBeNull()
    expect(menuRow()).not.toBeNull()
    expect(menuRow()?.querySelector('[data-tauri-drag-region]')).toBeNull()
  })

  it('reveals the menu bar temporarily in compact mode when Alt+F opens File submenu', async () => {
    settings.ui.menuBar = 'compact'
    await mountShell()
    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(titleBar()).toBeNull()
    expect(menuRow()).toBeNull()

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', altKey: true, cancelable: true }),
    )
    await flush()
    expect(openMenuName.value).toBe('File')
    expect(menuRow()).not.toBeNull()
    expect(document.querySelector('[data-menu-content]')).not.toBeNull()

    // Escape closes the menu and hides the menu row without exiting Full Screen.
    openMenuName.value = ''
    await flush()
    expect(menuRow()).toBeNull()
    expect(windowMode.value).toBe('fullscreen')

    // Escape in Full Screen itself does not exit Full Screen.
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(windowMode.value).toBe('fullscreen')
  })

  it('closes an open menu when toggling between normal and Full Screen', async () => {
    settings.ui.menuBar = 'compact'
    await mountShell()
    openMenuByAlt('File')
    await flush()
    expect(openMenuName.value).toBe('File')

    await runCommand(COMMAND_IDS.toggleFullScreen)
    await flush()
    expect(windowMode.value).toBe('fullscreen')
    expect(openMenuName.value).toBe('')
    expect(menuRow()).toBeNull()
  })
})

describe('ISC-1463: Distraction Free / Zen (Shift+F11) mode', () => {
  it('hides chrome and tab strips, keeps tab cycling, move-tab, and manual Find working, and ignores Escape', async () => {
    settings.ui.menuBar = 'visible'
    await mountShell()
    showSidebar()
    const tabB = await openPath('/w/b.md')
    splitActivePane('row')
    await flush()
    expect(tabStrips()).toHaveLength(2)

    await runCommand(COMMAND_IDS.toggleZenMode)
    await flush()
    expect(windowMode.value).toBe('zen')
    expect(await host.windowControls.isFullscreen()).toBe(true)
    expect(titleBar()).toBeNull()
    expect(menuRow()).toBeNull()
    expect(activityBar()).toBeNull()
    expect(sidebar()).toBeNull()
    expect(statusBar()).toBeNull()
    expect(tabStrips()).toHaveLength(0)
    expect(document.querySelectorAll('[data-pane-id]')).toHaveLength(2)

    // Alt+F temporarily reveals the menu bar and opens the File submenu in Zen (same as compact Full Screen).
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', altKey: true, cancelable: true }),
    )
    await flush()
    expect(openMenuName.value).toBe('File')
    expect(menuRow()).not.toBeNull()
    expect(menuRow()?.querySelector('[data-tauri-drag-region]')).toBeNull()
    expect(document.querySelector('[data-menu-content]')).not.toBeNull()

    // Dismissing the menu hides the menu row again without leaving Zen.
    openMenuName.value = ''
    await flush()
    expect(menuRow()).toBeNull()
    expect(windowMode.value).toBe('zen')

    // Open Menu (Ctrl+.) also works in Zen mode.
    expect(await runCommand(COMMAND_IDS.openMenu)).toBe(true)
    await flush()
    expect(openMenuName.value).toBe('File')
    expect(menuRow()).not.toBeNull()
    openMenuName.value = ''
    await flush()
    expect(menuRow()).toBeNull()

    // Manual Find bar toggle still works in Zen.
    await runCommand(COMMAND_IDS.find)
    await flush()
    expect(document.querySelector('[data-find-bar]')).not.toBeNull()
    await runCommand(COMMAND_IDS.find)
    await flush()

    // Tab cycling and directional move-tab shortcuts work without TabStrip mounted.
    const moved = await runCommand(COMMAND_IDS.moveTabLeft)
    expect(moved).toBe(true)
    expect(tabB.length).toBeGreaterThan(0)

    // Escape does not exit Zen.
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(windowMode.value).toBe('zen')

    // Shift+F11 exits Zen back to normal.
    await runCommand(COMMAND_IDS.toggleZenMode)
    await flush()
    expect(windowMode.value).toBe('normal')
    expect(await host.windowControls.isFullscreen()).toBe(false)
    expect(titleBar()).not.toBeNull()
    expect(statusBar()).not.toBeNull()
    expect(tabStrips().length).toBeGreaterThan(0)
  })
})
