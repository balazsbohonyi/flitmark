// @vitest-environment jsdom
/**
 * The view switcher in the tab strip (P9.3-T45, ISC-1340): with the setting `tabStrip` the pane of a
 * Markdown tab shows the live, reading and source icons before `+` and `∨` with a separator, the
 * current one in the primary color; other tabs and empty panes show none, and the content has no
 * floating control.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { openPath, resetDocuments } from '@/documents/store'
import { settings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import PaneView from '@/workbench/PaneView.vue'
import { panesOf } from '@/workbench/splitTree'
import {
  closeTabById,
  openSettingsTab,
  resetWorkbench,
  selectTab,
  setTabView,
  workbenchLayout,
} from '@/workbench/store'

let app: App | undefined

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

async function start(): Promise<string> {
  setHost(createMockHost({ files: { '/n/a.md': '# A\n\ntext\n', '/n/c.txt': 'plain\n' } }))
  const a = await openPath('/n/a.md')
  mountPanes()
  await settle()
  return a
}

const strip = (): HTMLElement | null => document.querySelector('[data-tab-strip]')
const switcher = (): HTMLElement | null =>
  document.querySelector('[data-tab-strip] [data-view-switcher="tabStrip"]')
const icons = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-tab-strip] [data-view-icon]'),
]
const floating = (): HTMLElement | null => document.querySelector('[data-view-switcher="floating"]')

const follows = (a: Element | null, b: Element | null): boolean =>
  a !== null &&
  b !== null &&
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

beforeEach(() => {
  if (!('getClientRects' in Range.prototype)) {
    Object.assign(Range.prototype, { getClientRects: () => [] })
  }
  settings.ui.markdownViewSwitcher = 'tabStrip'
  resetWorkbench()
  resetDocuments()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  settings.ui.markdownViewSwitcher = 'tabStrip'
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
  document.body.replaceChildren()
})

describe('ISC-1340: the switcher is in the tab strip of a Markdown tab', () => {
  it('has the code, the pencil and the glasses icon, source first, before + and the tab list', async () => {
    await start()
    expect(icons().map((icon) => icon.dataset.viewIcon)).toEqual(['source', 'live', 'reading'])
    expect(icons().map((icon) => icon.querySelector('svg')?.getAttribute('class'))).toEqual([
      expect.stringContaining('lucide-code-xml'),
      expect.stringContaining('lucide-pencil'),
      expect.stringContaining('lucide-glasses'),
    ])
    const actions = strip()?.querySelector('[data-tab-actions]') ?? null
    expect(actions?.contains(switcher())).toBe(true)
    const plus = strip()?.querySelector('[data-new-tab]') ?? null
    const list = strip()?.querySelector('[data-tab-list]') ?? null
    const last = icons()[2] ?? null // reading, the last of the three
    expect(follows(last, plus)).toBe(true)
    expect(follows(plus, list)).toBe(true)
  })

  it('has a thin separator between the icons and +, in the tab separator color', async () => {
    await start()
    const separator = document.querySelector('[data-view-separator]')
    expect(separator).not.toBeNull()
    expect(separator?.classList.contains('bg-tab-separator')).toBe(true)
    expect(separator?.classList.contains('w-px')).toBe(true)
    expect(follows(icons()[2] ?? null, separator)).toBe(true)
    expect(follows(separator, strip()?.querySelector('[data-new-tab]') ?? null)).toBe(true)
  })

  it('has icons the size of +, with no background, border or hover background', async () => {
    await start()
    const plus = strip()?.querySelector('[data-new-tab]')
    for (const icon of icons()) {
      const names = [...icon.classList]
      expect(names).toContain('size-6')
      expect(icon.querySelector('svg')?.classList.contains('size-4')).toBe(true)
      expect(plus?.classList.contains('size-6')).toBe(true)
      expect(plus?.querySelector('svg')?.classList.contains('size-4')).toBe(true)
      expect(
        names.filter((name) => /(^|:)(bg-|border)/.test(name)),
        icon.dataset.viewIcon,
      ).toEqual([])
    }
  })

  it('draws the current view in the tab text color with aria-pressed, the others muted', async () => {
    const a = await start()
    const state = (): string[] =>
      icons().map((icon) => {
        const names = [...icon.classList]
        const color = names.includes('text-tab-foreground') ? 'normal' : 'muted'
        return `${icon.dataset.viewIcon}:${color}:${String(icon.getAttribute('aria-pressed'))}`
      })
    expect(state()).toEqual(['source:muted:false', 'live:normal:true', 'reading:muted:false'])

    setTabView(a, 'reading')
    await settle()
    expect(state()).toEqual(['source:muted:false', 'live:muted:false', 'reading:normal:true'])

    setTabView(a, 'source')
    await settle()
    expect(state()).toEqual(['source:normal:true', 'live:muted:false', 'reading:muted:false'])

    // One text color on each: the current one carries no muted color, as two would be settled by
    // the order of the style sheet (the current icon was drawn muted by it in the real page).
    const current = icons()[0]
    expect(current?.classList.contains('text-tab-foreground')).toBe(true)
    expect(current?.classList.contains('text-tab-foreground/50')).toBe(false)
    // The others are the same color at half strength, brighter on hover, and no icon is primary.
    const other = icons()[1]
    expect(other?.classList.contains('text-tab-foreground/50')).toBe(true)
    expect(other?.classList.contains('text-tab-foreground')).toBe(false)
    expect(other?.classList.contains('hover:text-foreground')).toBe(true)
    for (const icon of icons()) expect(icon.classList.contains('text-primary')).toBe(false)
  })

  it('gives + and the tab list no background on hover or while open, as the icons have none', async () => {
    await start()
    for (const selector of ['[data-new-tab]', '[data-tab-list]']) {
      const names = [...(strip()?.querySelector(selector)?.classList ?? [])]
      expect(
        names.filter((name) => /(^|:)bg-/.test(name)),
        selector,
      ).toEqual([])
      expect(names, selector).toContain('hover:text-foreground')
    }
  })

  it('is in the group of every Markdown pane, and on none that shows another tab', async () => {
    const a = await start()
    expect(switcher()?.getAttribute('role')).toBe('group')

    const text = await openPath('/n/c.txt')
    selectTab(text)
    await settle()
    expect(switcher()).toBeNull()
    expect(icons()).toHaveLength(0)
    expect(document.querySelector('[data-view-separator]')).toBeNull()

    selectTab(openSettingsTab())
    await settle()
    expect(switcher()).toBeNull()

    selectTab(a)
    await settle()
    expect(icons()).toHaveLength(3)
  })

  it('is on a pane with no tab: none', async () => {
    const a = await start()
    closeTabById(a)
    await settle()
    expect(panesOf(workbenchLayout.value)).toHaveLength(1)
    expect(switcher()).toBeNull()
  })

  it('has no floating control in the content', async () => {
    await start()
    expect(floating()).toBeNull()
    expect(document.querySelectorAll('[data-view-icon]')).toHaveLength(3)
  })

  it('goes from the strip to the content when the setting changes, and back', async () => {
    await start()
    settings.ui.markdownViewSwitcher = 'floating'
    await settle()
    expect(icons()).toHaveLength(0)
    expect(floating()).not.toBeNull()
    settings.ui.markdownViewSwitcher = 'tabStrip'
    await settle()
    expect(icons()).toHaveLength(3)
    expect(floating()).toBeNull()
  })
})
