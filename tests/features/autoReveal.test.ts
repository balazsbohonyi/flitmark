// @vitest-environment jsdom
/**
 * The tree follows the active tab (P9.3-T38): ISC-1312 to ISC-1319. The watcher is the one the app
 * starts after it restores its session; each test starts and stops its own.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { openPath, resetDocuments } from '@/documents/store'
import { newUntitledTab, resetUntitled } from '@/documents/untitled'
import { resetReferences } from '@/features/references/store'
import {
  naming,
  resetTree,
  restoreWorkspace,
  scrollRequest,
  select,
  selectedPath,
  selectedPlaces,
  setTreeDrawn,
  takeUnheardScroll,
  toggleSelected,
  treeDragging,
  treeFocusRequest,
  treeRows,
} from '@/features/tree/store'
import { resetSettings, settings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { AUTO_REVEAL_DELAY_MS, startAutoReveal } from '@/workbench/autoReveal'
import {
  resetSidebar,
  showSidebar,
  sidebarPanel,
  sidebarVisible,
  toggleSidebar,
} from '@/workbench/sidebar'
import { stepTabs } from '@/workbench/tabCycle'
import { revealTabInSidebar } from '@/workbench/tabMenu'
import {
  closeTabById,
  focusPane,
  resetWorkbench,
  selectTab,
  splitActivePane,
  workbenchLayout,
} from '@/workbench/store'
import { toasts } from '../helpers/toasts'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

const FILES: Record<string, string> = {
  '/work/a.md': 'a\n',
  '/work/b.md': 'b\n',
  '/work/deep/er/d.md': 'd\n',
  '/work/other/z.md': 'z\n',
  '/work/third/sub/w.md': 'w\n',
  '/work/.idea/n.md': 'n\n',
  '/outside/o.md': 'o\n',
}

let stop: (() => void) | undefined

async function start(): Promise<void> {
  setHost(createMockHost({ files: FILES, roots: ['/work'] }))
  await restoreWorkspace([])
  await flush()
  stop = startAutoReveal(0)
  await flush()
}

/** Whether the tree has a row for the path, which it has once the folders above are open. */
const hasRow = (path: string): boolean =>
  treeRows.value.some((row) => 'path' in row && row.path === path)

beforeEach(() => {
  resetTree()
  resetWorkbench()
  resetDocuments()
  resetUntitled()
  resetSidebar()
  resetReferences()
  resetSettings()
})

afterEach(() => {
  stop?.()
  stop = undefined
  setHost(undefined)
  resetTree()
  resetSidebar()
  resetSettings()
})

describe('ISC-1312: the active file changes', () => {
  it('a tab click opens the folders above the file, selects its row and scrolls to it', async () => {
    await start()
    const a = await openPath('/work/a.md')
    const d = await openPath('/work/deep/er/d.md')
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
    expect(hasRow('/work/deep/er/d.md')).toBe(true)
    expect(scrollRequest.value).toMatchObject({ path: '/work/deep/er/d.md', kind: 'row' })
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    expect(scrollRequest.value).toMatchObject({ path: '/work/a.md' })
    selectTab(d)
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
  })

  it('Ctrl+Page Down and Ctrl+Page Up, which step the tabs, follow too', async () => {
    await start()
    await openPath('/work/a.md')
    await openPath('/work/deep/er/d.md')
    await flush()
    stepTabs('previous')
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    stepTabs('next')
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
  })

  it('opening a file and closing the tab in front of another both follow', async () => {
    await start()
    await openPath('/work/a.md')
    const d = await openPath('/work/deep/er/d.md')
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
    closeTabById(d)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
  })

  it('two quick switches end on the second file, whichever reveal finishes first', async () => {
    await start()
    const a = await openPath('/work/a.md')
    const d = await openPath('/work/deep/er/d.md')
    await flush()
    selectTab(a)
    selectTab(d)
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    // The folders of a file never shown have to be listed first, so its reveal is the slow one.
    await openPath('/work/third/sub/w.md')
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
  })

  it('a row chosen in the tree while the folders are being listed is not overwritten', async () => {
    await start()
    await openPath('/work/b.md')
    await flush()
    // The folders of this file are listed one after the other, so its reveal is still going.
    await openPath('/work/third/sub/w.md')
    select('/work/b.md', '/work')
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
  })

  it('moving the focus to another pane follows', async () => {
    await start()
    await openPath('/work/a.md')
    const first = workbenchLayout.value.activePane
    splitActivePane('row')
    await openPath('/work/deep/er/d.md')
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
    focusPane(first)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
  })
})

describe('ISC-1313: a restored session', () => {
  it('selects the active file once the folders are open', async () => {
    setHost(createMockHost({ files: FILES, roots: ['/work'] }))
    // The tab is there before the tree has a folder, as it is when a session is restored.
    await openPath('/work/deep/er/d.md')
    await flush()
    expect(selectedPath.value).toBeNull()
    stop = startAutoReveal(0)
    await flush()
    expect(selectedPath.value).toBeNull()
    await restoreWorkspace([])
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
    expect(hasRow('/work/deep/er/d.md')).toBe(true)
  })
})

describe('ISC-1314: the sidebar and the keyboard are left alone', () => {
  it('a hidden sidebar stays hidden, Outline stays Outline, and the tree is on the file when shown', async () => {
    await start()
    const a = await openPath('/work/a.md')
    await openPath('/work/deep/er/d.md')
    await flush()
    showSidebar('outline')
    selectTab(a)
    await flush()
    expect(sidebarPanel.value).toBe('outline')
    expect(selectedPath.value).toBe('/work/a.md')
    toggleSidebar()
    expect(sidebarVisible.value).toBe(false)
    await openPath('/work/b.md')
    await flush()
    expect(sidebarVisible.value).toBe(false)
    expect(selectedPath.value).toBe('/work/b.md')
    expect(treeFocusRequest.value).toBeNull()
  })

  it('a scroll asked for while the tree is not drawn waits for it, and one asked for while it is drawn does not', async () => {
    await start()
    takeUnheardScroll()
    await openPath('/work/deep/er/d.md')
    await flush()
    expect(takeUnheardScroll()).toMatchObject({ path: '/work/deep/er/d.md', kind: 'row' })
    expect(takeUnheardScroll()).toBeNull()
    setTreeDrawn(true)
    await openPath('/work/a.md')
    await flush()
    expect(takeUnheardScroll()).toBeNull()
    setTreeDrawn(false)
  })
})

describe('ISC-1315: a file with no row', () => {
  it('does nothing and says nothing for a file outside the folders, one the tree hides and an untitled tab', async () => {
    await start()
    await openPath('/work/a.md')
    await flush()
    toasts.clear()
    const before = scrollRequest.value
    await openPath('/outside/o.md')
    await flush()
    await openPath('/work/.idea/n.md')
    await flush()
    await newUntitledTab()
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    expect(scrollRequest.value).toBe(before)
    expect(hasRow('/work/.idea/n.md')).toBe(false)
    expect(toasts.all).toEqual([])
  })
})

describe('ISC-1316 and ISC-1317: what the tree keeps and what it replaces', () => {
  it('opens only the folders above the file and leaves the others open', async () => {
    await start()
    await openPath('/work/deep/er/d.md')
    await openPath('/work/other/z.md')
    await flush()
    expect(hasRow('/work/deep/er/d.md')).toBe(true)
    expect(hasRow('/work/other/z.md')).toBe(true)
    await openPath('/work/third/sub/w.md')
    await flush()
    expect(hasRow('/work/deep/er/d.md')).toBe(true)
    expect(hasRow('/work/other/z.md')).toBe(true)
    expect(hasRow('/work/third/sub/w.md')).toBe(true)
  })

  it('replaces a selection of several rows with the one row', async () => {
    await start()
    const a = await openPath('/work/a.md')
    await openPath('/work/b.md')
    await flush()
    select('/work/a.md', '/work')
    toggleSelected('/work/b.md', '/work')
    expect(selectedPlaces.value).toHaveLength(2)
    selectTab(a)
    await flush()
    expect(selectedPlaces.value).toEqual([{ root: '/work', path: '/work/a.md' }])
  })
})

describe('ISC-1318: a rename box and a drag', () => {
  it('does nothing while a name box is open, and the box keeps its row', async () => {
    await start()
    const a = await openPath('/work/a.md')
    await openPath('/work/b.md')
    await flush()
    select('/work/b.md', '/work')
    naming.value = { kind: 'rename', path: '/work/b.md', root: '/work', error: null }
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    expect(naming.value).toMatchObject({ kind: 'rename', path: '/work/b.md' })
  })

  it('does nothing while a row is dragged', async () => {
    await start()
    const a = await openPath('/work/a.md')
    await openPath('/work/b.md')
    await flush()
    treeDragging.value = true
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    treeDragging.value = false
  })

  it('a rename box opened while the folders are still opening stops the reveal', async () => {
    await start()
    const a = await openPath('/work/a.md')
    await openPath('/work/deep/er/d.md')
    await flush()
    select('/work/deep/er/d.md', '/work')
    selectTab(a)
    naming.value = { kind: 'rename', path: '/work/deep/er/d.md', root: '/work', error: null }
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
  })
})

describe('ISC-1319: the setting off', () => {
  it('leaves the tree as it is, and the tab menu item still reveals', async () => {
    await start()
    const a = await openPath('/work/a.md')
    const d = await openPath('/work/deep/er/d.md')
    await flush()
    settings.workspace.autoReveal = false
    select('/work/b.md', '/work')
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    await openPath('/work/other/z.md')
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    await revealTabInSidebar(d)
    await flush()
    expect(selectedPath.value).toBe('/work/deep/er/d.md')
  })

  it('turning it on reveals nothing until the next change of tab', async () => {
    await start()
    settings.workspace.autoReveal = false
    const a = await openPath('/work/a.md')
    await openPath('/work/deep/er/d.md')
    await flush()
    expect(selectedPath.value).toBeNull()
    settings.workspace.autoReveal = true
    await flush()
    expect(selectedPath.value).toBeNull()
    selectTab(a)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
  })
})

describe('ISC-1346: tabs stepped through quickly reveal once', () => {
  const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

  async function startDelayed(delayMs: number): Promise<Record<'a' | 'b' | 'd' | 'z', string>> {
    setHost(createMockHost({ files: FILES, roots: ['/work'] }))
    await restoreWorkspace([])
    await flush()
    stop = startAutoReveal(delayMs)
    await flush()
    const a = await openPath('/work/a.md')
    const b = await openPath('/work/b.md')
    const d = await openPath('/work/deep/er/d.md')
    const z = await openPath('/work/other/z.md')
    await pause(delayMs + 40)
    await flush()
    return { a, b, d, z }
  }

  it('is 100 ms, longer than a held key takes between two steps', () => {
    expect(AUTO_REVEAL_DELAY_MS).toBe(100)
  })

  it('a run of steps closer together than the delay reveals the file it stops on, once', async () => {
    const { a, b, d, z } = await startDelayed(150)
    expect(selectedPath.value).toBe('/work/other/z.md')
    const before = scrollRequest.value?.n ?? 0
    for (const id of [a, b, d, a, b, d, z, a, b]) {
      selectTab(id)
      await nextTick()
      await pause(5)
    }
    // Nothing has been revealed while the steps go on.
    expect(selectedPath.value).toBe('/work/other/z.md')
    expect(scrollRequest.value?.n ?? 0).toBe(before)
    await pause(300)
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    expect(scrollRequest.value?.n ?? 0).toBe(before + 1)
  })

  it('a step that waits longer than the delay is revealed, each one', async () => {
    const { a, b } = await startDelayed(30)
    const before = scrollRequest.value?.n ?? 0
    selectTab(a)
    await pause(90)
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    selectTab(b)
    await pause(90)
    await flush()
    expect(selectedPath.value).toBe('/work/b.md')
    expect(scrollRequest.value?.n ?? 0).toBe(before + 2)
  })

  it('stopping the watcher drops a reveal that is waiting', async () => {
    const { a } = await startDelayed(80)
    const before = scrollRequest.value?.n ?? 0
    selectTab(a)
    await nextTick()
    stop?.()
    stop = undefined
    await pause(200)
    await flush()
    expect(scrollRequest.value?.n ?? 0).toBe(before)
  })
})
