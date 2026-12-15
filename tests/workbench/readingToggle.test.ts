// @vitest-environment jsdom
/**
 * Toggle Reading View and the reading icon (P9.2-T30, ISC-1119 to ISC-1120, ISC-1151): a press
 * switches only its own tab, and the command does the same for the active tab. The icons themselves
 * are tested in viewSwitcher.test.ts and tabStrip.test.ts (P9.3-T45).
 */
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { openPath, resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { getCommand, runCommand, shortcutLabel } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { installKeybindings } from '@/workbench/keyboard'
import PaneView from '@/workbench/PaneView.vue'
import { panesOf } from '@/workbench/splitTree'
import {
  closeTabById,
  openSettingsTab,
  openThemePreviewTab,
  resetWorkbench,
  selectTab,
  setTabView,
  tabView,
  workbenchLayout,
} from '@/workbench/store'
import { toggleReading } from '@/workbench/viewMode'
import { beforeReadingOf } from '@/workbench/store'

let app: App | undefined
let removeCommands: () => void

function mountPanes(): void {
  const parent = document.createElement('div')
  document.body.append(parent)
  const panes = () =>
    panesOf(workbenchLayout.value).map((pane) =>
      h(PaneView, {
        key: pane.id,
        pane,
        active: pane.id === workbenchLayout.value.activePane,
      }),
    )
  app = createApp({ render: () => h(TooltipProvider, null, { default: panes }) })
  app.mount(parent)
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** The icon of a view in the tab strip of the pane that is shown. */
const icon = (view: string): HTMLButtonElement | null =>
  document.querySelector(`[data-tab-strip] [data-view-icon="${view}"]`)

/** The editor on screen is in reading view, as its own state says. */
function readingOnScreen(): boolean {
  const element = document.querySelector<HTMLElement>('.cm-editor')
  const view = element === null ? null : EditorView.findFromDOM(element)
  return view?.dom.classList.contains('cm-reading') === true
}

async function start(): Promise<[string, string]> {
  setHost(
    createMockHost({
      files: {
        '/n/a.md': '# A\n\ntext\n',
        '/n/b.md': '# B\n\ntext\n',
        '/n/c.txt': 'plain\n',
        '/n/d.md': '# D\n',
      },
    }),
  )
  const a = await openPath('/n/a.md')
  const b = await openPath('/n/b.md')
  mountPanes()
  await settle()
  return [a, b]
}

beforeEach(() => {
  if (!('getClientRects' in Range.prototype)) {
    Object.assign(Range.prototype, { getClientRects: () => [] })
  }
  resetWorkbench()
  resetDocuments()
  removeCommands = registerDefaultCommands()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  removeCommands()
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
  document.body.replaceChildren()
})

describe('ISC-1119: a press switches only its own tab', () => {
  it('goes to reading and back to the editing view the tab had, and leaves the others alone', async () => {
    const [a, b] = await start()
    selectTab(a)
    await settle()
    setTabView(a, 'source')
    await settle()

    icon('reading')?.click()
    await settle()
    expect(tabView(a)).toBe('reading')
    expect(tabView(b)).toBe('live')
    expect(readingOnScreen()).toBe(true)

    // Toggle Reading View goes back to what the tab showed before reading.
    await runCommand(COMMAND_IDS.toggleReadingView)
    await settle()
    expect(tabView(a)).toBe('source')
    expect(readingOnScreen()).toBe(false)

    const c = await openPath('/n/d.md')
    expect(tabView(c)).toBe('live')
  })

  it('goes back to live for a tab that was never edited in source', async () => {
    const [, b] = await start()
    expect(toggleReading(b)).toBe('reading')
    expect(toggleReading(b)).toBe('live')
  })

  it('forgets what a closed tab showed before reading', async () => {
    const [a] = await start()
    setTabView(a, 'source')
    toggleReading(a)
    expect(beforeReadingOf(a).view).toBe('source')
    closeTabById(a)
    expect(beforeReadingOf(a)).toEqual({ view: 'live', plain: false })
  })
})

describe('ISC-1120: the Toggle Reading View command', () => {
  it('is in the View group, and in the menu', async () => {
    const command = getCommand(COMMAND_IDS.toggleReadingView)
    expect(command?.title).toBe('Toggle Reading View')
    expect(command?.group).toBe('View')
    const { buildMenuEntries } = await import('@/shell/menuEntries')
    const ids = buildMenuEntries('other').flatMap((entry) =>
      entry.kind === 'item' ? [entry.id] : [],
    )
    expect(ids).toContain(COMMAND_IDS.toggleReadingView)
  })

  it('shows On while the active tab reads, and acts on the active tab only', async () => {
    const [a, b] = await start()
    const command = getCommand(COMMAND_IDS.toggleReadingView)
    selectTab(a)
    await settle()
    expect(command?.state?.()).toBe(false)
    await runCommand(COMMAND_IDS.toggleReadingView)
    expect(tabView(a)).toBe('reading')
    expect(tabView(b)).toBe('live')
    expect(command?.state?.()).toBe(true)

    selectTab(b)
    await settle()
    expect(command?.state?.()).toBe(false)
    await runCommand(COMMAND_IDS.toggleReadingView)
    await runCommand(COMMAND_IDS.toggleReadingView)
    expect(tabView(b)).toBe('live')
    expect(tabView(a)).toBe('reading')
  })

  it('is disabled without a Markdown tab', async () => {
    await start()
    const text = await openPath('/n/c.txt')
    selectTab(text)
    await settle()
    const command = getCommand(COMMAND_IDS.toggleReadingView)
    expect(command?.enabled?.()).toBe(false)
    await expect(runCommand(COMMAND_IDS.toggleReadingView)).resolves.toBe(false)
    selectTab(openSettingsTab())
    expect(command?.enabled?.()).toBe(false)
  })
})

describe('ISC-1151: Ctrl+R toggles the reading view', () => {
  let uninstall: () => void

  beforeEach(() => {
    uninstall = installKeybindings(document, 'other')
  })

  afterEach(() => {
    uninstall()
  })

  const ctrlR = { key: 'r', code: 'KeyR', ctrlKey: true }

  /** Sends a keydown from `from`, as a key press bubbles up to the page, and returns the event. */
  function press(from: EventTarget, props: Record<string, unknown>): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...props })
    from.dispatchEvent(event)
    return event
  }

  it('is the shortcut of the command, shown in the palette and the View menu as Ctrl+R', async () => {
    expect(getCommand(COMMAND_IDS.toggleReadingView)?.keybinding).toBe('Mod+R')
    expect(shortcutLabel(COMMAND_IDS.toggleReadingView, 'other')).toBe('Ctrl+R')
    const { buildMenuEntries } = await import('@/shell/menuEntries')
    const entry = buildMenuEntries('other').find(
      (item) => item.kind === 'item' && item.id === COMMAND_IDS.toggleReadingView,
    )
    expect(entry).toBeDefined()
  })

  it('switches the active Markdown tab, from the page and from inside the editor, once a press', async () => {
    const [a, b] = await start()
    selectTab(a)
    await settle()
    expect(press(document.body, ctrlR).defaultPrevented).toBe(true)
    await settle()
    expect(tabView(a)).toBe('reading')

    // From inside the editor, where CodeMirror asks the app first and the page hears it too.
    const content = document.querySelector('.cm-content')
    if (content === null) throw new Error('no editor')
    expect(press(content, ctrlR).defaultPrevented).toBe(true)
    await settle()
    expect(tabView(a)).toBe('live')
    expect(tabView(b)).toBe('live')
  })

  it('switches from the input of the find bar too, which has the focus when it opens', async () => {
    const [a] = await start()
    selectTab(a)
    await settle()
    await runCommand(COMMAND_IDS.find)
    await settle()
    const field = document.querySelector<HTMLInputElement>('[data-find-input]')
    if (field === null) throw new Error('no find bar')
    field.focus()
    expect(document.activeElement).toBe(field)
    expect(press(field, ctrlR).defaultPrevented).toBe(true)
    await settle()
    expect(tabView(a)).toBe('reading')
  })

  it('is still taken from the page where the command is disabled, so the window never reloads', async () => {
    await start()
    const text = await openPath('/n/c.txt')
    selectTab(text)
    await settle()
    expect(getCommand(COMMAND_IDS.toggleReadingView)?.enabled?.()).toBe(false)
    expect(press(document.body, ctrlR).defaultPrevented).toBe(true)
    await settle()
    expect(tabView(text)).toBe('live')

    selectTab(openSettingsTab())
    await settle()
    expect(press(document.body, ctrlR).defaultPrevented).toBe(true)
    selectTab(openThemePreviewTab())
    await settle()
    expect(press(document.body, ctrlR).defaultPrevented).toBe(true)
  })

  it('leaves Ctrl+Shift+R and a plain R alone, which this command does not take', async () => {
    const [a] = await start()
    selectTab(a)
    await settle()
    press(document.body, { key: 'R', code: 'KeyR', ctrlKey: true, shiftKey: true })
    press(document.body, { key: 'r', code: 'KeyR' })
    await settle()
    expect(tabView(a)).toBe('live')
  })
})
