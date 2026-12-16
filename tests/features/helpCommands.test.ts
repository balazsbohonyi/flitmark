// @vitest-environment jsdom
/**
 * The Help group (P9.3-T49, ISC-1352, ISC-1353): Keyboard Shortcuts, Open Config Folder and About
 * mdmate as registry commands, and the About dialog with the name, the version, the license and one
 * link that asks the host for its own fixed address.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { tooltipApp } from '../helpers/tooltips'
import AboutDialog from '@/features/about/AboutDialog.vue'
import { aboutOpen, aboutVersion } from '@/features/about/state'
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
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { resetWorkbench, settingsCategoryOf, settingsTabId } from '@/workbench/store'

const HELP = [COMMAND_IDS.keyboardShortcuts, COMMAND_IDS.openConfigFolder, COMMAND_IDS.about]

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
  aboutVersion.value = null
  host = createMockHost({ files: {}, roots: [] })
  setHost(host)
  removeCommands = registerDefaultCommands()
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(AboutDialog)
  app.mount(root)
  mounted = { app, root }
  await flush()
})

afterEach(() => {
  aboutOpen.value = false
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
      'Open Config Folder',
      'About mdmate',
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

  it('Open Config Folder asks the host to show the folder of settings.json', async () => {
    await runCommand(COMMAND_IDS.openConfigFolder)
    expect(host.openedFolders).toEqual([MOCK_CONFIG_FOLDER])
  })
})

describe('the About dialog', () => {
  it('is not there until About mdmate runs', async () => {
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
    expect(text()).toContain('mdmate')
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

  it('its link asks the host to open the project page, once per click, and gives no address', async () => {
    await runCommand(COMMAND_IDS.about)
    await flush()
    const link = dialog()?.querySelector<HTMLElement>('[data-about-link]')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('href')).toBeNull()
    link?.click()
    await flush()
    expect(host.projectPageOpened.value).toBe(1)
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
