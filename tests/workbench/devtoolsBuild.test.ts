/**
 * ISC-1570: a production build has no developer tools anywhere a user can reach them: no command
 * (so no palette row, Keyboard row, keybindings template entry or F12), no Tools menu item, and no
 * Settings row or `settings.json` template entry. A dev build keeps all of them. The build is
 * switched by stubbing `import.meta.env.DEV`, which `devtoolsAvailable` reads at call time.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { keybindingsTemplate } from '@/features/keybindings/template'
import { commandRows } from '@/features/palette/rows'
import { rowsMatching, rowsOf } from '@/features/settings/rows'
import { settingsTemplate } from '@/features/settings/templates'
import { buildMenuBar, findMenuItem } from '@/shell/menuModel'
import { clearCommands, getCommand, listCommands } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'

let removeCommands: (() => void) | undefined

afterEach(() => {
  removeCommands?.()
  removeCommands = undefined
  clearCommands()
  vi.unstubAllEnvs()
})

function build(dev: boolean): void {
  vi.stubEnv('DEV', dev)
  removeCommands = registerDefaultCommands()
}

const toolsMenu = () => buildMenuBar('other').find((menu) => menu.label === 'Tools')

describe('ISC-1570: developer tools exist in a dev build only', () => {
  it('a production build registers no Toggle Developer Tools command', () => {
    build(false)
    expect(getCommand(COMMAND_IDS.toggleDevtools)).toBeUndefined()
    expect(listCommands().map((command) => command.id)).not.toContain(COMMAND_IDS.toggleDevtools)
    expect(commandRows('developer').map((row) => row.key)).not.toContain(COMMAND_IDS.toggleDevtools)
    expect(keybindingsTemplate().text).not.toContain(COMMAND_IDS.toggleDevtools)
  })

  it('a production build has no Developer Tools menu item and no line left after the last item', () => {
    build(false)
    expect(findMenuItem(buildMenuBar('other'), COMMAND_IDS.toggleDevtools)).toBeUndefined()
    for (const menu of buildMenuBar('other')) {
      expect(menu.items.at(-1)?.kind, menu.label).not.toBe('separator')
      expect(menu.items[0]?.kind, menu.label).not.toBe('separator')
    }
    expect(toolsMenu()?.items.length).toBeGreaterThan(0)
  })

  it('a production build shows no Developer tools setting, on the screen, in a search or in the template', () => {
    build(false)
    expect(rowsOf('advanced').map((row) => row.key)).not.toContain('devtools')
    expect(rowsMatching('developer').map((row) => row.key)).not.toContain('devtools')
    expect(settingsTemplate().text).not.toContain('"devtools"')
  })

  it('a dev build keeps the command, the menu item, the setting and its template entry', () => {
    build(true)
    expect(getCommand(COMMAND_IDS.toggleDevtools)).toBeDefined()
    expect(findMenuItem(buildMenuBar('other'), COMMAND_IDS.toggleDevtools)).toBeDefined()
    expect(rowsOf('advanced').map((row) => row.key)).toContain('devtools')
    expect(settingsTemplate().text).toContain('"devtools"')
    expect(keybindingsTemplate().text).toContain(COMMAND_IDS.toggleDevtools)
  })
})
