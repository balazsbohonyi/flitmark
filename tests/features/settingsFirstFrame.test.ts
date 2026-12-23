// @vitest-environment jsdom
/**
 * What the Settings tab draws in its first frame and what follows it (issue #37). The frame is a
 * list of waiting work here, so a test decides when it is out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type App } from 'vue'
import SettingsView from '@/features/settings/SettingsView.vue'
import { resetSettingsState } from '@/features/settings/store'
import { resetSettings } from '@/lib/settings'
import type { SettingsCategory } from '@/lib/settingsCategories'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { registerDefaultCommands } from '@/workbench/defaultCommands'
import { openSettingsTab, resetWorkbench, setSettingsCategory } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'

const waiting = vi.hoisted(() => new Set<() => void>())
vi.mock('@/lib/afterFrame', () => ({
  afterFrame: (work: () => void) => {
    waiting.add(work)
    return () => waiting.delete(work)
  },
}))

let app: App | undefined
let removeCommands: () => void
let root: HTMLElement
let tabId = ''

async function mountSettings(category: SettingsCategory): Promise<void> {
  tabId = openSettingsTab(category)
  root = document.createElement('div')
  document.body.append(root)
  app = tooltipApp(SettingsView, { tabId })
  app.mount(root)
  await nextTick()
}

async function frameOut(): Promise<void> {
  const work = [...waiting]
  waiting.clear()
  for (const run of work) run()
  await nextTick()
}

const has = (selector: string): boolean => root.querySelector(selector) !== null
const rows = (): string[] =>
  [...root.querySelectorAll<HTMLElement>('[data-settings-panel] [data-setting-row]')].map(
    (row) => row.dataset.settingRow ?? '',
  )

beforeEach(() => {
  resetSettings()
  resetSettingsState()
  setHost(createMockHost())
  removeCommands = registerDefaultCommands()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  root.remove()
  removeCommands()
  waiting.clear()
  resetWorkbench()
  setHost(undefined)
})

describe('ISC-1620: the first frame of Appearance', () => {
  it('holds the groups and the rows above the font presets, and the rest follows', async () => {
    await mountSettings('appearance')
    expect(has('[data-settings-category="advanced"]')).toBe(true)
    const first = rows()
    expect(first.length).toBeGreaterThan(3)
    expect(first).not.toContain('fonts.preset')
    expect(has('[data-font-presets]')).toBe(false)
    expect(has('[data-theme-grid]')).toBe(false)

    const before = [...root.querySelectorAll('[data-settings-panel] [data-setting-row]')]
    await frameOut()
    expect(has('[data-font-presets]')).toBe(true)
    expect(has('[data-theme-grid]')).toBe(true)
    // ISC-1621: what was drawn is the same elements, still first, so nothing above them pushes them.
    const after = [...root.querySelectorAll('[data-settings-panel] [data-setting-row]')]
    expect(after.slice(0, before.length)).toEqual(before)
    expect(rows()[before.length]).toBe('fonts.preset')
  })

  it('ISC-1621: keeps room for the scrollbar that comes with the rest', async () => {
    await mountSettings('appearance')
    const panel = root.querySelector('[data-settings-panel]')
    expect(panel?.classList.contains('[scrollbar-gutter:stable]')).toBe(true)
  })

  it('is the same when Appearance is chosen from another group', async () => {
    await mountSettings('appearance')
    await frameOut()
    setSettingsCategory(tabId, 'editor')
    await nextTick()
    await frameOut()
    setSettingsCategory(tabId, 'appearance')
    await nextTick()
    expect(has('[data-theme-grid]')).toBe(false)
    expect(has('[data-font-presets]')).toBe(false)
    await frameOut()
    expect(has('[data-theme-grid]')).toBe(true)
    expect(has('[data-font-presets]')).toBe(true)
  })

  it('leaves nothing waiting once the tab is closed', async () => {
    await mountSettings('appearance')
    expect(waiting.size).toBe(1)
    app?.unmount()
    app = undefined
    expect(waiting.size).toBe(0)
  })
})

describe('ISC-1622: nothing else waits', () => {
  it.each(['editor', 'files', 'keyboard', 'advanced'] as const)(
    'draws all of %s in its first frame',
    async (category) => {
      await mountSettings(category)
      const first = root.innerHTML
      expect(rows().length + root.querySelectorAll('[data-setting-action]').length).toBeGreaterThan(
        0,
      )
      await frameOut()
      expect(root.innerHTML).toBe(first)
    },
  )

  it('draws all a search finds at once', async () => {
    await mountSettings('appearance')
    const box = root.querySelector<HTMLInputElement>('[data-settings-search]')
    if (box === null) throw new Error('no search box')
    box.value = 'theme'
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(has('[data-theme-grid]')).toBe(true)
  })
})

describe('afterFrame', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('waits for the second animation frame, and can be called off before either', async () => {
    const { afterFrame } =
      await vi.importActual<typeof import('@/lib/afterFrame')>('@/lib/afterFrame')
    const queue = new Map<number, () => void>()
    let next = 0
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      queue.set(++next, run)
      return next
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => queue.delete(id))
    const frame = (): void => {
      const due = [...queue.values()]
      queue.clear()
      for (const run of due) run()
    }
    const work = vi.fn()

    afterFrame(work)
    frame()
    expect(work).not.toHaveBeenCalled()
    frame()
    expect(work).toHaveBeenCalledTimes(1)

    afterFrame(work)()
    frame()
    const callOff = afterFrame(work)
    frame()
    callOff()
    frame()
    expect(work).toHaveBeenCalledTimes(1)
  })
})
