// @vitest-environment jsdom
/**
 * The three-view model behind the Markdown view switcher (P9.3-T44, ISC-1334 to ISC-1337): picking a
 * view, and Ctrl+click on an icon, which opens the view to the right or switches the linked partner.
 * Large files are in tests/documents/largeRender.test.ts. From T45 the file also mounts the icons
 * (ISC-1341, ISC-1342): the floating variant, the hints, and what each icon does when pressed.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { openPath, resetDocuments } from '@/documents/store'
import { settings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { setKeybindingOverrides } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import PaneView from '@/workbench/PaneView.vue'
import { panesOf, paneOfTab } from '@/workbench/splitTree'
import {
  beforeReadingOf,
  resetWorkbench,
  selectTab,
  setTabView,
  tabView,
  toggleMaximize,
  workbenchLayout,
} from '@/workbench/store'
import type { TabView } from '@/workbench/tabs'
import { isLinked, openOtherView, partnerOf } from '@/workbench/tabLinks'
import {
  pickView,
  switcherView,
  toggleReading,
  viewIconHint,
  viewKeyFor,
} from '@/workbench/viewMode'

const VIEWS: TabView[] = ['live', 'reading', 'source']

async function start(): Promise<string> {
  setHost(createMockHost({ files: { '/n/a.md': '# A\n\ntext\n', '/n/c.txt': 'plain\n' } }))
  return openPath('/n/a.md')
}

const paneTabs = (): string[][] => panesOf(workbenchLayout.value).map((pane) => [...pane.tabs])

/** Puts a tab in a view the plain way, as a restored session does. */
function put(tab: string, view: TabView): void {
  setTabView(tab, view)
}

let app: App | undefined
let removeCommands: (() => void) | undefined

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
  removeCommands?.()
  removeCommands = undefined
  setKeybindingOverrides({})
  settings.ui.markdownViewSwitcher = 'tabStrip'
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
  document.body.replaceChildren()
})

describe('ISC-1384: no switcher in a pane beside a maximized one', () => {
  const switchersIn = (paneId: string): string[] =>
    [...document.querySelectorAll(`[data-pane-id="${paneId}"] [data-view-switcher]`)].map(
      (element) => element.getAttribute('data-view-switcher') ?? '',
    )

  it.each(['tabStrip', 'floating'] as const)(
    'hides the %s switcher while another pane is maximized, and shows it again after',
    async (position) => {
      settings.ui.markdownViewSwitcher = position
      const a = await start()
      const b = openOtherView(a, 'reading')
      if (b === undefined) throw new Error('no second tab')
      const first = paneOfTab(workbenchLayout.value, a)?.id ?? ''
      const second = paneOfTab(workbenchLayout.value, b)?.id ?? ''
      expect(first).not.toBe(second)
      mountPanes()
      await settle()
      expect(switchersIn(first)).toEqual([position])
      expect(switchersIn(second)).toEqual([position])

      toggleMaximize(first)
      await settle()
      expect(switchersIn(first)).toEqual([position])
      expect(switchersIn(second)).toEqual([])

      toggleMaximize(first)
      await settle()
      expect(switchersIn(first)).toEqual([position])
      expect(switchersIn(second)).toEqual([position])
    },
  )
})

describe('ISC-1337: the switcher view of an ordinary tab is its view', () => {
  it('is live, reading or source as the tab says', async () => {
    const a = await start()
    for (const view of VIEWS) {
      put(a, view)
      expect(switcherView(a)).toBe(view)
    }
  })
})

describe('pickView: a click on an icon', () => {
  it.each(VIEWS.flatMap((from) => VIEWS.map((to) => [from, to] as const)))(
    'goes from %s to %s',
    async (from, to) => {
      const a = await start()
      put(a, from)
      pickView(a, to)
      expect(tabView(a)).toBe(to)
    },
  )

  it('changes only its own tab', async () => {
    const a = await start()
    const text = await openPath('/n/c.txt')
    pickView(a, 'source')
    expect(tabView(a)).toBe('source')
    expect(tabView(text)).toBe('live')
  })

  it('remembers the view before reading, as Toggle Reading View does, and nothing else', async () => {
    const a = await start()
    put(a, 'source')
    pickView(a, 'reading')
    expect(beforeReadingOf(a).view).toBe('source')
    // Ctrl+R from there goes back to the source.
    expect(toggleReading(a)).toBe('source')
  })

  it('does nothing on the current view, reading included', async () => {
    const a = await start()
    pickView(a, 'reading')
    const before = beforeReadingOf(a)
    pickView(a, 'reading')
    expect(tabView(a)).toBe('reading')
    expect(beforeReadingOf(a)).toBe(before)
  })
})

describe('ISC-1334: Ctrl+click on an icon of an unlinked tab', () => {
  const cases = VIEWS.flatMap((start) =>
    VIEWS.filter((target) => target !== start).map((target) => [start, target] as const),
  )

  it.each(cases)(
    'from %s opens %s in a new pane to the right, linked, and leaves the first tab alone',
    async (first, target) => {
      const a = await start()
      put(a, first)
      const opened = openOtherView(a, target)
      if (opened === undefined) throw new Error('nothing opened')
      expect(paneTabs()).toEqual([[a], [opened]])
      expect(tabView(opened)).toBe(target)
      expect(tabView(a)).toBe(first)
      expect(partnerOf(a)).toBe(opened)
      expect(partnerOf(opened)).toBe(a)
      // The new tab has not come from reading or from anywhere: Ctrl+R has nothing to go back to.
      expect(beforeReadingOf(opened)).toEqual({ view: 'live', plain: false })
    },
  )
})

describe('ISC-1336: Ctrl+click on the current view', () => {
  it.each(VIEWS)('opens nothing on an unlinked tab in %s', async (view) => {
    const a = await start()
    put(a, view)
    expect(openOtherView(a, view)).toBeUndefined()
    expect(paneTabs()).toEqual([[a]])
    expect(isLinked(a)).toBe(false)
    expect(tabView(a)).toBe(view)
  })

  it('shows the partner of a linked tab and changes neither view', async () => {
    const a = await start()
    const b = openOtherView(a, 'reading')
    if (b === undefined) throw new Error('nothing opened')
    selectTab(a)
    expect(workbenchLayout.value.activePane).toBe(paneOfTab(workbenchLayout.value, a)?.id)

    expect(openOtherView(a, 'live')).toBe(b)
    expect(workbenchLayout.value.activePane).toBe(paneOfTab(workbenchLayout.value, b)?.id)
    expect([tabView(a), tabView(b)]).toEqual(['live', 'reading'])
    expect(paneTabs()).toEqual([[a], [b]])
  })
})

describe('ISC-1335: Ctrl+click on a linked tab switches its partner', () => {
  const cases = VIEWS.flatMap((mine) =>
    VIEWS.flatMap((theirs) =>
      VIEWS.filter((target) => target !== mine).map((target) => [mine, theirs, target] as const),
    ),
  )

  it.each(cases)(
    'a tab in %s with a partner in %s, Ctrl+click on %s: the partner is in it and shown',
    async (mine, theirs, target) => {
      const a = await start()
      const b = openOtherView(a, 'reading')
      if (b === undefined) throw new Error('nothing opened')
      put(a, mine)
      put(b, theirs)
      selectTab(a)

      expect(openOtherView(a, target)).toBe(b)
      expect(tabView(b)).toBe(target)
      expect(tabView(a)).toBe(mine)
      expect(paneTabs()).toEqual([[a], [b]])
      expect(partnerOf(a)).toBe(b)
      expect(partnerOf(b)).toBe(a)
      expect(workbenchLayout.value.activePane).toBe(paneOfTab(workbenchLayout.value, b)?.id)
    },
  )
})

// ---------------------------------------------------------------------------------------------
// T45: the icons themselves.

/** The icon of a view in the pane that shows the tab. */
function icon(tabId: string, view: TabView): HTMLElement {
  const pane = paneOfTab(workbenchLayout.value, tabId)
  const found = document.querySelector<HTMLElement>(
    `[data-pane-id="${pane?.id ?? ''}"] [data-view-icon="${view}"]`,
  )
  if (found === null) throw new Error(`no ${view} icon for ${tabId}`)
  return found
}

async function click(element: HTMLElement, ctrl = false): Promise<void> {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: ctrl }))
  await settle()
}

async function startMounted(): Promise<string> {
  removeCommands = registerDefaultCommands()
  const a = await start()
  mountPanes()
  await settle()
  return a
}

describe('ISC-1334 to ISC-1336: each icon does what its view says', () => {
  for (const variant of ['tabStrip', 'floating'] as const) {
    it(`a click puts this tab in the icon's view and no other tab, with ${variant}`, async () => {
      settings.ui.markdownViewSwitcher = variant
      const a = await startMounted()
      const text = await openPath('/n/c.txt')
      selectTab(a)
      await settle()
      for (const view of ['reading', 'source', 'live', 'source', 'reading'] as const) {
        await click(icon(a, view))
        expect(tabView(a), view).toBe(view)
        expect(tabView(text)).toBe('live')
      }
    })

    it(`a Ctrl+click opens the icon's view to the right, linked, and the first tab stays, with ${variant}`, async () => {
      settings.ui.markdownViewSwitcher = variant
      for (const view of ['reading', 'source'] as const) {
        resetWorkbench()
        resetDocuments()
        app?.unmount()
        document.body.replaceChildren()
        const a = await startMounted()
        await click(icon(a, view), true)
        const b = partnerOf(a)
        if (b === undefined) throw new Error('no partner')
        expect(tabView(b), view).toBe(view)
        expect(tabView(a)).toBe('live')
        expect(paneTabs()).toEqual([[a], [b]])
      }
    })
  }

  it("a Ctrl+click on a linked tab puts the partner in the icon's view and shows it", async () => {
    const a = await startMounted()
    await click(icon(a, 'reading'), true)
    const b = partnerOf(a)
    if (b === undefined) throw new Error('no partner')
    selectTab(a)
    await settle()
    await click(icon(a, 'source'), true)
    expect(tabView(b)).toBe('source')
    expect(tabView(a)).toBe('live')
    expect(paneTabs()).toEqual([[a], [b]])
    expect(workbenchLayout.value.activePane).toBe(paneOfTab(workbenchLayout.value, b)?.id)
  })

  it('a click on the icon of the current view changes nothing', async () => {
    const a = await startMounted()
    await click(icon(a, 'live'))
    await click(icon(a, 'live'), true)
    expect(tabView(a)).toBe('live')
    expect(paneTabs()).toEqual([[a]])
  })
})

describe('ISC-1342: the key that reaches a view in one press', () => {
  const before = { view: 'live', plain: false } as const

  it('is reading from live and source, source from live and reading, live from source', () => {
    expect(viewKeyFor('live', before, 'reading')).toBe('reading')
    expect(viewKeyFor('source', before, 'reading')).toBe('reading')
    expect(viewKeyFor('live', before, 'source')).toBe('raw')
    expect(viewKeyFor('reading', before, 'source')).toBe('raw')
    expect(viewKeyFor('source', before, 'live')).toBe('raw')
  })

  it('is the reading key to live only from a reading that came from rendered live', () => {
    expect(viewKeyFor('reading', before, 'live')).toBe('reading')
    expect(viewKeyFor('reading', { view: 'source', plain: false }, 'live')).toBeNull()
    expect(viewKeyFor('reading', { view: 'live', plain: true }, 'live')).toBeNull()
  })

  it('is none for the view the tab is in', () => {
    for (const view of ['live', 'reading', 'source'] as const) {
      expect(viewKeyFor(view, before, view)).toBeNull()
    }
  })

  it('names the view, marks the current one, shows the key and what a Ctrl+click does', () => {
    expect(viewIconHint('reading', false, 'Ctrl+R', false)).toBe(
      'Reading view\nPress Ctrl+R\nCtrl+click to open to the right',
    )
    expect(viewIconHint('source', true, undefined, false)).toBe('Current view: Source')
    expect(viewIconHint('live', false, undefined, false)).toBe(
      'Live preview\nCtrl+click to open to the right',
    )
    expect(viewIconHint('live', false, 'Ctrl+E', true)).toBe(
      'Live preview\nPress Ctrl+E\nCtrl+click to show it in the linked tab',
    )
    expect(viewIconHint('live', true, undefined, true)).toBe(
      'Current view: Live preview\nCtrl+click to show the linked tab',
    )
  })
})

describe('ISC-1342: the hint on each icon', () => {
  /** A tooltip measures itself with a ResizeObserver, which jsdom does not have. */
  const original = globalThis.ResizeObserver
  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe = (): undefined => undefined
      unobserve = (): undefined => undefined
      disconnect = (): undefined => undefined
    }
  })
  afterEach(() => {
    globalThis.ResizeObserver = original
  })

  /** The hint after the pointer rests on an icon, as the page shows it. */
  async function hintOn(element: HTMLElement): Promise<string> {
    element.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 900))
    await settle()
    const text = document.body.querySelector('[data-hover-hint]')?.textContent ?? ''
    // Escape closes the tooltip, so the next icon's hint is the only one open.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    element.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }))
    await settle()
    expect(document.body.querySelector('[data-hover-hint]')).toBeNull()
    // The tooltip repeats its text for a screen reader.
    const half = text.length / 2
    return text.slice(0, half) === text.slice(half) ? text.slice(0, half) : text
  }

  it('reads the key from the bindings of the two commands, default and rebound', async () => {
    const a = await startMounted()
    expect(await hintOn(icon(a, 'reading'))).toBe(
      'Reading view\nPress Ctrl+R\nCtrl+click to open to the right',
    )
    expect(await hintOn(icon(a, 'live'))).toBe('Current view: Live preview')

    setKeybindingOverrides({ [COMMAND_IDS.toggleRawSource]: 'Alt+J' })
    await settle()
    expect(await hintOn(icon(a, 'source'))).toBe(
      'Source\nPress Alt+J\nCtrl+click to open to the right',
    )
  })

  it('says none for live after a reading that came from source, and Ctrl+R for one from live', async () => {
    const a = await startMounted()
    setTabView(a, 'source')
    toggleReading(a)
    await settle()
    expect(await hintOn(icon(a, 'live'))).toBe('Live preview\nCtrl+click to open to the right')
    expect(await hintOn(icon(a, 'source'))).toBe(
      'Source\nPress Ctrl+E\nCtrl+click to open to the right',
    )

    setTabView(a, 'live')
    toggleReading(a)
    await settle()
    expect(await hintOn(icon(a, 'live'))).toBe(
      'Live preview\nPress Ctrl+R\nCtrl+click to open to the right',
    )
  })

  it('has no title attribute on any icon, the hint is a tooltip', async () => {
    const a = await startMounted()
    for (const view of ['live', 'reading', 'source'] as const) {
      expect(icon(a, view).hasAttribute('title')).toBe(false)
    }
    settings.ui.markdownViewSwitcher = 'floating'
    await settle()
    for (const view of ['live', 'reading', 'source'] as const) {
      expect(icon(a, view).hasAttribute('title')).toBe(false)
    }
  })
})

describe('ISC-1341: the floating switcher', () => {
  const floating = (): HTMLElement | null =>
    document.querySelector('[data-view-switcher="floating"]')

  async function startFloating(): Promise<string> {
    settings.ui.markdownViewSwitcher = 'floating'
    return startMounted()
  }

  it('is a rounded, filled, bordered control over the content, with the strip free of icons', async () => {
    await startFloating()
    const pill = floating()
    expect(pill).not.toBeNull()
    const names = [...(pill?.classList ?? [])]
    expect(names).toEqual(
      expect.arrayContaining(['absolute', 'top-1.5', 'rounded-[min(var(--radius-md),10px)]']),
    )
    expect(names).toEqual(expect.arrayContaining(['border', 'border-handle', 'bg-tabstrip']))
    expect(pill?.style.right).toMatch(/^\d+(\.\d+)?px$/)
    expect(pill?.parentElement?.contains(document.querySelector('.cm-editor'))).toBe(true)
    expect(document.querySelectorAll('[data-tab-strip] [data-view-icon]')).toHaveLength(0)
    expect(document.querySelector('[data-view-separator]')).toBeNull()
  })

  it('shows the current icon and folds the other two until hover or focus, with a transition reduced motion turns off', async () => {
    const a = await startFloating()
    const classesOf = (view: TabView): string[] => [...icon(a, view).classList]
    const folded = (view: TabView): boolean => classesOf(view).includes('max-w-0')
    expect([folded('live'), folded('reading'), folded('source')]).toEqual([false, true, true])
    // Source is the first button of the pill, as it is in the strip, when it is shown.
    expect(floating()?.querySelector('button')?.getAttribute('data-view-icon')).toBe('source')

    for (const view of ['live', 'reading', 'source'] as const) {
      const names = classesOf(view)
      // Open when the pill is hovered or has the focus, and growing by width and opacity.
      expect(names).toContain('group-hover/switcher:max-w-7')
      expect(names).toContain('group-focus-within/switcher:max-w-7')
      expect(names).toContain('group-hover/switcher:opacity-100')
      expect(names).toContain('group-focus-within/switcher:opacity-100')
      expect(names).toContain('motion-reduce:transition-none')
      expect(names.some((name) => name.startsWith('transition-'))).toBe(true)
    }
    expect(floating()?.classList.contains('group/switcher')).toBe(true)

    // Separators show with the pill open, on every icon but the first.
    expect(classesOf('source')).not.toContain('group-hover/switcher:border-l')
    expect(classesOf('live')).toContain('border-tab-separator')
    // No icon of the pill is primary: the current one has the strip's text color, the rest half of it.
    expect(classesOf('live')).toContain('text-tab-foreground')
    expect(classesOf('reading')).toContain('text-tab-foreground/50')
    for (const view of ['live', 'reading', 'source'] as const) {
      expect(classesOf(view)).not.toContain('text-primary')
    }
    expect(classesOf('live')).toContain('group-hover/switcher:border-l')
    expect(classesOf('reading')).toContain('group-focus-within/switcher:border-l')

    await click(icon(a, 'source'))
    expect([folded('live'), folded('reading'), folded('source')]).toEqual([true, true, false])
  })

  it('stands over the minimap edge, and a gap from the scrollbar when the minimap goes', async () => {
    const original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      readonly #callback: () => void
      constructor(callback: () => void) {
        this.#callback = callback
        fire = () => this.#callback()
      }
      observe = (): undefined => undefined
      unobserve = (): undefined => undefined
      disconnect = (): undefined => undefined
    } as unknown as typeof ResizeObserver
    let fire = (): void => undefined
    try {
      await startFloating()
      const scroller = document.querySelector<HTMLElement>('.cm-scroller')
      if (scroller === null) throw new Error('no scroller')
      Object.defineProperty(scroller, 'offsetWidth', { configurable: true, value: 500 })
      Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 491 })
      const minimap = document.createElement('div')
      minimap.className = 'cm-md-minimap'
      Object.defineProperty(minimap, 'offsetWidth', { configurable: true, value: 100 })
      document.querySelector('.cm-editor')?.append(minimap)
      fire()
      await settle()
      // The room is 109 px: the 9 px scrollbar and the 100 px minimap; the pill's centre is on the edge.
      expect(floating()?.style.right).toBe('95px')

      minimap.remove()
      fire()
      await settle()
      expect(floating()?.style.right).toBe('17px')
    } finally {
      globalThis.ResizeObserver = original
    }
  })

  it('is on a Markdown tab only, and not on a text tab', async () => {
    const a = await startFloating()
    expect(floating()).not.toBeNull()
    const text = await openPath('/n/c.txt')
    selectTab(text)
    await settle()
    expect(floating()).toBeNull()
    selectTab(a)
    await settle()
    expect(floating()).not.toBeNull()
  })

  it('has aria on the group and each icon, the pressed one for the current view', async () => {
    const a = await startFloating()
    expect(floating()?.getAttribute('role')).toBe('group')
    expect(floating()?.getAttribute('aria-label')).toBe('Markdown view')
    expect(
      (['live', 'reading', 'source'] as const).map((view) =>
        icon(a, view).getAttribute('aria-pressed'),
      ),
    ).toEqual(['true', 'false', 'false'])
    expect(icon(a, 'reading').getAttribute('aria-label')).toBe('Read this file')
  })
})
