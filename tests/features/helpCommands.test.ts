// @vitest-environment jsdom
/**
 * The Help group (P9.3-T49, ISC-1352, ISC-1353): Keyboard Shortcuts, Open Config Folder and About
 * Flitmark as registry commands, and the About dialog with the name, the version, the license and one
 * link that asks the host for its own fixed address.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, type App } from 'vue'
import { focusRingClasses } from '../helpers/focusRings'
import { tooltipApp } from '../helpers/tooltips'
import AboutDialog from '@/features/about/AboutDialog.vue'
import { aboutOpen, aboutVersion } from '@/features/about/state'
import LicensesDialog from '@/features/licenses/LicensesDialog.vue'
import { licensesOpen } from '@/features/licenses/state'
import { resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import {
  createMockHost,
  MOCK_APP_VERSION,
  MOCK_CONFIG_FOLDER,
  type MockHost,
} from '@/platform/mock'
import {
  clearCommands,
  COMMAND_GROUPS,
  getCommand,
  listCommands,
  runCommand,
} from '@/workbench/commands'
import { registerCommand } from '@/workbench/commands'
import { installKeybindings } from '@/workbench/keyboard'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { resetWorkbench, settingsCategoryOf, settingsTabId } from '@/workbench/store'

const HELP = [
  COMMAND_IDS.keyboardShortcuts,
  COMMAND_IDS.releaseNotes,
  COMMAND_IDS.openConfigFolder,
  COMMAND_IDS.about,
]

/** The two dialogs side by side, as AppShell mounts them. */
const Dialogs = defineComponent({ render: () => [h(AboutDialog), h(LicensesDialog)] })

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let removeCommands: () => void
let mounted: { app: App; root: HTMLElement } | undefined

beforeEach(async () => {
  clearCommands()
  resetDocuments()
  resetWorkbench()
  aboutOpen.value = false
  licensesOpen.value = false
  aboutVersion.value = null
  host = createMockHost({ files: {}, roots: [] })
  setHost(host)
  removeCommands = registerDefaultCommands()
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(Dialogs)
  app.mount(root)
  mounted = { app, root }
  await flush()
})

afterEach(() => {
  aboutOpen.value = false
  licensesOpen.value = false
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  removeCommands()
  document.body.replaceChildren()
})

const dialog = (): HTMLElement | null => document.body.querySelector('[data-about-dialog]')
const text = (): string => dialog()?.textContent.replace(/\s+/g, ' ').trim() ?? ''

describe('the Help commands', () => {
  it('are in a Help group, the last of the groups', () => {
    expect(COMMAND_GROUPS.at(-1)).toBe('Help')
    const ids = listCommands()
      .filter((command) => command.group === 'Help')
      .map((command) => command.id)
    expect(ids).toEqual(HELP)
    expect(HELP.map((id) => getCommand(id)?.title)).toEqual([
      'Keyboard Shortcuts',
      'Release Notes',
      'Open Config Folder',
      'About Flitmark',
    ])
  })

  it('Keyboard Shortcuts opens Settings at the Keyboard category', async () => {
    await runCommand(COMMAND_IDS.keyboardShortcuts)
    const id = settingsTabId()
    expect(id).toBeDefined()
    expect(settingsCategoryOf(id ?? '')).toBe('keyboard')
  })

  it('Keyboard Shortcuts moves an open Settings tab from another category, and opens no second tab', async () => {
    await runCommand(COMMAND_IDS.openSettings)
    const id = settingsTabId()
    expect(id).toBeDefined()
    expect(settingsCategoryOf(id ?? '')).toBe('appearance')
    await runCommand(COMMAND_IDS.keyboardShortcuts)
    expect(settingsTabId()).toBe(id)
    expect(settingsCategoryOf(id ?? '')).toBe('keyboard')
  })

  it('Release Notes asks the host once, with no address (ISC-1538)', async () => {
    const open = vi.spyOn(host, 'openReleaseNotes')
    await runCommand(COMMAND_IDS.releaseNotes)
    expect(host.releaseNotesOpened.value).toBe(1)
    expect(open.mock.calls).toEqual([[]])
  })

  it('Open Config Folder asks the host to show the folder of settings.json', async () => {
    await runCommand(COMMAND_IDS.openConfigFolder)
    expect(host.openedFolders).toEqual([MOCK_CONFIG_FOLDER])
  })
})

describe('the About dialog', () => {
  it('is not there until About Flitmark runs', async () => {
    expect(dialog()).toBeNull()
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(dialog()).not.toBeNull()
  })

  it('shows the name, the host version and the license, as a shadcn dialog', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(dialog()?.getAttribute('data-slot')).toBe('dialog-content')
    expect(dialog()?.getAttribute('role')).toBe('dialog')
    expect(text()).toContain('Flitmark')
    expect(dialog()?.querySelector('[data-about-version]')?.textContent).toBe(MOCK_APP_VERSION)
    expect(dialog()?.querySelector('[data-about-license]')?.textContent).toBe('MIT')
  })

  it('names the version and license the package says', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      version: string
      license: string
    }
    expect(MOCK_APP_VERSION).toBe(pkg.version)
    expect(pkg.license).toBe('MIT')
  })

  it('has the app icon in the first column and the text in the second (ISC-1393)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const grid = dialog()?.firstElementChild
    expect(grid?.children).toHaveLength(2)
    const logo = grid?.children[0]
    expect(logo?.tagName).toBe('IMG')
    expect(logo?.hasAttribute('data-about-logo')).toBe(true)
    expect(logo?.getAttribute('src')).toMatch(/icon\.png/)
    const column = grid?.children[1]
    expect(column?.textContent).toContain('Flitmark')
    expect(column?.querySelector('[data-about-version]')).not.toBeNull()
    expect(column?.querySelector('[data-about-link]')).not.toBeNull()
    expect(column?.querySelector('img')).toBeNull()
  })

  it('its GitHub address is a text link, not a Button, and one click asks the host once with no address (ISC-1394)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const link = dialog()?.querySelector<HTMLElement>('[data-about-link]')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('href')).toBeNull()
    expect(link?.getAttribute('data-slot')).toBeNull()
    expect(link?.textContent.trim()).toBe('github.com/balazsbohonyi/flitmark')
    const classes = (link?.className ?? '').split(/\s+/)
    expect(classes).not.toContain('border')
    expect(classes.some((name) => /^(bg-|inline-flex|h-\d|px-)/.test(name))).toBe(false)
    expect(link?.querySelector('svg')).toBeNull()
    link?.click()
    await flush()
    expect(host.projectPageOpened.value).toBe(1)
  })

  it('says "Powered by open-source software" before the link, and the last words open the Licenses dialog (ISC-1395)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const line = dialog()?.querySelector('[data-about-powered]')
    expect(line?.textContent.replace(/\s+/g, ' ').trim()).toBe('Powered by open-source software')
    const link = dialog()?.querySelector('[data-about-link]')
    expect(line?.compareDocumentPosition(link as Node) === Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      true,
    )
    const words = line?.querySelector<HTMLElement>('[data-about-licenses]')
    expect(words?.textContent.trim()).toBe('open-source software')
    expect(document.body.querySelector('[data-licenses-dialog]')).toBeNull()
    words?.click()
    await flush()
    expect(licensesOpen.value).toBe(true)
    expect(document.body.querySelector('[data-licenses-dialog]')).not.toBeNull()
    // About stays under it.
    expect(dialog()).not.toBeNull()
  })

  it('a click inside the Licenses dialog leaves About open, and Escape closes only Licenses and focuses its link (ISC-1395)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const words = dialog()?.querySelector<HTMLElement>('[data-about-licenses]')
    words?.click()
    await flush()
    const licenses = document.body.querySelector<HTMLElement>('[data-licenses-dialog]')
    expect(licenses).not.toBeNull()
    licenses?.querySelector<HTMLElement>('[data-licenses-software]')?.click()
    await flush()
    expect(aboutOpen.value).toBe(true)
    expect(licensesOpen.value).toBe(true)
    expect(host.licenseLinksOpened).toHaveLength(1)
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(licensesOpen.value).toBe(false)
    expect(document.body.querySelector('[data-licenses-dialog]')).toBeNull()
    expect(aboutOpen.value).toBe(true)
    expect(dialog()).not.toBeNull()
    expect(document.activeElement).toBe(dialog()?.querySelector('[data-about-licenses]'))
  })

  it('opens with the focus on the dialog, so no control shows a focus ring (ISC-1400)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(document.activeElement).toBe(dialog())
    expect(dialog()?.querySelector('[data-about-licenses]')).not.toBe(document.activeElement)
    expect(dialog()?.matches(':focus-visible, :focus')).toBe(true)
    expect(dialog()?.className).toContain('outline-none')
  })

  it('draws no focus ring on any control, and the controls can still take focus (ISC-1400)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(focusRingClasses(dialog()!)).toEqual([])
    for (const selector of ['[data-about-licenses]', '[data-about-link]', '[data-about-close]']) {
      const control = dialog()?.querySelector<HTMLElement>(selector)
      control?.focus()
      expect(document.activeElement).toBe(control)
    }
  })

  it('has one Close button at the bottom right, below the text, that closes it (ISC-1399)', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const button = dialog()?.querySelector<HTMLElement>('[data-about-close]')
    expect(button?.textContent.trim()).toBe('Close')
    expect(button?.closest('[data-slot="dialog-footer"]')?.className).toMatch(/sm:justify-end/)
    expect(
      dialog()!.firstElementChild!.compareDocumentPosition(button!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(dialog()?.querySelector('[data-slot="dialog-close"]:not([data-about-close])')).toBeNull()
    button?.click()
    await flush()
    expect(aboutOpen.value).toBe(false)
    expect(dialog()).toBeNull()
  })

  it('Escape closes it and focus goes back to where it was', async () => {
    const origin = document.createElement('button')
    document.body.append(origin)
    origin.focus()
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(dialog()).not.toBeNull()
    expect(dialog()?.contains(document.activeElement)).toBe(true)
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(dialog()).toBeNull()
    expect(aboutOpen.value).toBe(false)
    expect(document.activeElement).toBe(origin)
  })

  it('keeps every shortcut held while About is open, also after Licenses on top of it closed', async () => {
    const run = vi.fn()
    const stop = [
      registerCommand({
        id: 'test.behind',
        title: 'Behind',
        group: 'App',
        keybinding: 'Mod+Shift+Y',
        run,
      }),
      installKeybindings(window, 'other'),
    ]
    const press = async (): Promise<void> => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'y',
          code: 'KeyY',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
      await flush()
    }
    try {
      await press()
      expect(run).toHaveBeenCalledTimes(1)
      await runCommand(COMMAND_IDS.about)
      await flush()
      await press()
      expect(run).toHaveBeenCalledTimes(1)
      dialog()?.querySelector<HTMLElement>('[data-about-licenses]')?.click()
      await flush()
      await press()
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      await flush()
      expect(licensesOpen.value).toBe(false)
      expect(aboutOpen.value).toBe(true)
      await press()
      expect(run).toHaveBeenCalledTimes(1)
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      await flush()
      expect(aboutOpen.value).toBe(false)
      await press()
      expect(run).toHaveBeenCalledTimes(2)
    } finally {
      for (const off of stop) off()
    }
  })

  it('opens again after it was closed', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    await runCommand(COMMAND_IDS.about)
    await flush()
    expect(dialog()).not.toBeNull()
  })
})
