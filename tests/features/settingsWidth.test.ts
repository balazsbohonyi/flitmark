// @vitest-environment jsdom
/**
 * The Settings content has a widest size, the one that holds four theme cards in a row (ISC-1286):
 * past it the content stops growing and the window leaves empty space at the right.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import SettingsView from '@/features/settings/SettingsView.vue'
import { loadSettings, resetSettingsState, watchSettingsFile } from '@/features/settings/store'
import { loadThemes, resetThemesState, watchThemesFolder } from '@/features/themes/store'
import { resetSettings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { openSettingsTab, resetWorkbench } from '@/workbench/store'
import { resetDocuments } from '@/documents/store'
import { tooltipApp } from '../helpers/tooltips'

Object.assign(HTMLElement.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

let screen: { app: App; root: HTMLElement } | undefined
const stops: (() => void)[] = []

async function mountScreen(category: 'appearance' | 'editor'): Promise<HTMLElement> {
  setHost(createMockHost({ files: {} }))
  await loadSettings()
  await loadThemes()
  stops.push(await watchSettingsFile(), await watchThemesFolder())
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(SettingsView, { tabId: openSettingsTab(category) })
  app.mount(root)
  screen = { app, root }
  for (let round = 0; round < 8; round++) {
    await settle()
    await nextTick()
  }
  return root
}

afterEach(() => {
  screen?.app.unmount()
  screen?.root.remove()
  screen = undefined
  for (const stop of stops.splice(0)) stop()
  resetThemesState()
  resetSettingsState()
  resetSettings()
  resetWorkbench()
  resetDocuments()
})

const root = resolve(import.meta.dirname, '../..')
const tokens = readFileSync(resolve(root, 'src/styles/tokens.css'), 'utf8')

describe('ISC-1286: the Settings content stops growing at four theme cards', () => {
  it('holds every category inside one wrapper with the widest-size class, under the panel', async () => {
    for (const category of ['appearance', 'editor'] as const) {
      const page = await mountScreen(category)
      const panel = page.querySelector('[data-settings-panel]')
      expect(panel?.children).toHaveLength(1)
      const content = panel?.firstElementChild
      expect(content?.hasAttribute('data-settings-content')).toBe(true)
      expect(content?.className).toContain('max-w-settings')
      expect(content?.querySelector('[data-settings-heading]')).not.toBeNull()
      screen?.app.unmount()
      screen?.root.remove()
      screen = undefined
      for (const stop of stops.splice(0)) stop()
    }
  })

  it('is as wide as four cards of 20rem, three gaps of 3rem and the grid’s own 1rem of padding', () => {
    const width = /--spacing-settings:\s*([\d.]+)rem;/.exec(tokens)?.[1]
    expect(Number(width)).toBe(4 * 20 + 3 * 3 + 1)
    // The same numbers the grid is built from: the step to four columns is where that fits.
    const cards = readFileSync(resolve(root, 'src/features/themes/ThemeCards.vue'), 'utf8')
    expect(cards).toContain('gap-12')
    expect(cards).toContain('p-2')
    expect(cards).toContain('@[74rem]:grid-cols-[repeat(4,minmax(0,20rem))]')
    expect(cards).not.toMatch(/repeat\((?:[5-9]|\d\d),/)
  })
})
