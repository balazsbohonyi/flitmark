// @vitest-environment jsdom
/**
 * The three-view model behind the Markdown view switcher (P9.3-T44, ISC-1334 to ISC-1337): picking a
 * view, and Ctrl+click on an icon, which opens the view to the right or switches the linked partner.
 * Large files are in tests/documents/largeRender.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openPath, resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { panesOf, paneOfTab } from '@/workbench/splitTree'
import {
  beforeReadingOf,
  resetWorkbench,
  selectTab,
  setTabView,
  tabView,
  workbenchLayout,
} from '@/workbench/store'
import type { TabView } from '@/workbench/tabs'
import { isLinked, openOtherView, partnerOf } from '@/workbench/tabLinks'
import { pickView, switcherView, toggleReading } from '@/workbench/viewMode'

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

beforeEach(() => {
  resetWorkbench()
  resetDocuments()
})

afterEach(() => {
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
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
