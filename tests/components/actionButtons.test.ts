// @vitest-environment jsdom
/**
 * Action buttons (ISC-1254): the buttons that finish something in Settings and the Sheet (Create
 * preset, Create theme, Done) are the primary color with the primary-foreground label, the same
 * pair the chosen Comfort or Compact has, and that pair reads in every built-in theme.
 *
 * The first thing that can go wrong is not a color: the class that merges the Button's classes
 * (`cn`) takes a custom size such as `text-compact` for a text color and drops the label color that
 * came before it. So the contract is read from the rendered buttons, not from the class strings.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { Button } from '@/components/ui/button'
import SettingsView from '@/features/settings/SettingsView.vue'
import { loadSettings, resetSettingsState, watchSettingsFile } from '@/features/settings/store'
import {
  loadThemes,
  resetThemesState,
  settledThemes,
  watchThemesFolder,
} from '@/features/themes/store'
import { BUILT_IN_IDS } from '@/lib/builtinThemes'
import { contrast, parseColor } from '@/lib/color'
import { resetSettings } from '@/lib/settings'
import { effectiveTokens } from '@/lib/themes'
import { setHost } from '@/platform'
import { createMockHost, MOCK_SETTINGS_FILE, MOCK_THEMES_FOLDER } from '@/platform/mock'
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
async function flush(): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await settle()
    await nextTick()
  }
}

const q = <T extends Element = HTMLElement>(selector: string): T | null =>
  document.querySelector<T>(selector)

/** A Button of one variant and size, as the app draws it, and the classes it ends up with. */
function classesOf(variant: string, size: string): string[] {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(Button, { variant, size })
  app.mount(root)
  const found = [...(root.querySelector('button')?.classList ?? [])]
  app.unmount()
  root.remove()
  return found
}

/** The label color class each variant puts on its button, which no size may take away. */
const LABEL: [string, string][] = [
  ['default', 'text-primary-foreground'],
  ['secondary', 'text-secondary-foreground'],
  ['destructive', 'text-destructive'],
  ['link', 'text-primary'],
]
const SIZES = ['default', 'xs', 'sm', 'lg', 'icon', 'icon-xs', 'icon-sm', 'icon-lg']

describe('ISC-1254: a Button keeps its label color in every size', () => {
  for (const [variant, label] of LABEL) {
    it(`the ${variant} variant keeps ${label}`, () => {
      const lost = SIZES.filter((size) => !classesOf(variant, size).includes(label))
      expect(lost).toEqual([])
    })
  }

  it('the default Button keeps its primary background too', () => {
    const lost = SIZES.filter((size) => !classesOf('default', size).includes('bg-primary'))
    expect(lost).toEqual([])
  })
})

let screen: { app: App; root: HTMLElement } | undefined
const stops: (() => void)[] = []

const ONE_THEME = '{ "name": "Zed", "base": "light", "colors": {} }'

async function mountScreen(): Promise<void> {
  const host = createMockHost({
    files: {
      [MOCK_SETTINGS_FILE]: '{ "theme": "Zed" }',
      [`${MOCK_THEMES_FOLDER}/Zed.json`]: ONE_THEME,
    },
  })
  setHost(host)
  await loadSettings()
  await loadThemes()
  stops.push(await watchSettingsFile(), await watchThemesFolder())
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(SettingsView, { tabId: openSettingsTab('appearance') })
  app.mount(root)
  screen = { app, root }
  await flush()
}

async function press(selector: string): Promise<void> {
  const button = q(selector)
  if (button === null) throw new Error(`no ${selector}`)
  button.click()
  await flush()
  await settledThemes()
  await flush()
}

beforeEach(() => {
  resetSettings()
  resetSettingsState()
  resetThemesState()
  document.documentElement.className = 'dark'
})

afterEach(async () => {
  await settledThemes()
  while (stops.length > 0) stops.pop()?.()
  screen?.app.unmount()
  screen?.root.remove()
  screen = undefined
  document.body.replaceChildren()
  resetDocuments()
  resetWorkbench()
  setHost(undefined)
})

/**
 * The colors a button in the page ends up with: its background class and its label class. The
 * chosen Comfort says them for its "on" state (`data-[state=on]:bg-primary`), which is the same
 * color once it is on.
 */
function pairOf(button: Element | null): { fill: string; label: string } {
  if (button === null) throw new Error('no such button')
  const classes = [...button.classList].map((name) => name.replace('data-[state=on]:', ''))
  return {
    fill: classes.find((name) => name === 'bg-primary') ?? '(none)',
    label: classes.find((name) => name === 'text-primary-foreground') ?? '(none)',
  }
}
const PRIMARY = { fill: 'bg-primary', label: 'text-primary-foreground' }

describe('ISC-1254: the action buttons in the page', () => {
  it('Create preset, Create theme and Done all wear the same pair as the chosen Comfort', async () => {
    await mountScreen()
    const chosen = pairOf(q('[data-font-density-choice][data-state="on"]'))
    expect(chosen).toEqual(PRIMARY)

    await press('[data-font-preset-new]')
    expect(pairOf(q('[data-font-preset-form-submit]'))).toEqual(chosen)

    await press('[data-theme-new]')
    expect(pairOf(q('[data-theme-new-create]'))).toEqual(chosen)
  })

  it('Done, in the Sheet of a theme being edited, wears it too', async () => {
    await mountScreen()
    await press('[data-theme-new]')
    const name = q<HTMLInputElement>('[data-theme-new-name]')
    if (name === null) throw new Error('no Name field')
    name.value = 'Made here'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    await press('[data-theme-new-create]')
    expect(pairOf(q('[data-theme-sheet-done]'))).toEqual(PRIMARY)
  })
})

describe('ISC-1254: the pair reads in every built-in theme', () => {
  for (const palette of BUILT_IN_IDS) {
    it(`${palette}: primary-foreground on primary is at least 4.5`, () => {
      const tokens = effectiveTokens({ palette, overrides: new Map() })
      const label = tokens.get('primary-foreground')
      const fill = tokens.get('primary')
      if (label === undefined || fill === undefined) throw new Error('no primary pair')
      expect(contrast(parseColor(label), parseColor(fill))).toBeGreaterThanOrEqual(4.5)
    })
  }
})
