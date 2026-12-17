// @vitest-environment jsdom
/**
 * Pressing Escape in the editor closes an open Find/Replace bar (P9.3-T73):
 * - ISC-1438: closing Find and Find+Replace from the editor keeps focus in the editor, scopes to
 *   the pane where Escape was pressed, and works in Reading view.
 * - ISC-1439: layered Escape precedence — multi-selection / range collapse, selected image/diagram,
 *   and diagram source editing consume Escape before Find closes; Find closes before folder-search
 *   marks are dismissed.
 */
import { EditorSelection, EditorState, StateEffect } from '@codemirror/state'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import type { Follower } from '@/documents/follower'
import { loadEngines } from '@/editor/diagram'
import { selectImage, selectedImageOf } from '@/editor/livePreview/blocks'
import { searchHitsOf } from '@/editor/matchTicks'
import { resetSearch } from '@/features/search/store'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import SidebarFrame from '@/shell/SidebarFrame.vue'
import { clearCommands, runCommand } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { findBars, openFind, resetFind } from '@/workbench/find'
import { installKeybindings } from '@/workbench/keyboard'
import { resetSidebar } from '@/workbench/sidebar'
import { findPane } from '@/workbench/splitTree'
import {
  focusPane,
  resetWorkbench,
  setTabView,
  splitActivePane,
  workbenchLayout,
} from '@/workbench/store'
import WorkbenchView from '@/workbench/WorkbenchView.vue'

class FakeObserver {
  observe = (): undefined => undefined
  unobserve = (): undefined => undefined
  disconnect = (): undefined => undefined
}
Object.assign(globalThis, { ResizeObserver: FakeObserver })

beforeAll(async () => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  await loadEngines()
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await settle()
    await nextTick()
  }
}
async function until(ready: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400 && !ready(); tries++) await settle()
  await flush()
}

const DIAGRAM_FENCE = '```mermaid\nflowchart LR\n  A[Start] --> B[Done]\n```'
const FILES: Record<string, string> = {
  '/work/a.md': 'alpha needle alpha\nsecond needle line\n',
  '/work/b.md': 'beta needle beta\nsecond beta line\n',
  '/work/diagram.md': `top\n\n${DIAGRAM_FENCE}\n\nbottom\n`,
  '/work/image.md': 'top\n\n![alt](photo.png)\n\nbottom\n',
}

let host: MockHost
let mounted: { app: App; root: HTMLElement } | undefined
let removeCommands: (() => void) | undefined
let uninstallKeys: (() => void) | undefined

async function mountApp(): Promise<void> {
  host = createMockHost({ files: FILES, roots: ['/work'] })
  setHost(host)
  await restoreWorkspace([])
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(TooltipProvider, { delayDuration: 0 }, () => [h(SidebarFrame), h(WorkbenchView)]),
  })
  app.mount(root)
  mounted = { app, root }
  await flush()
}

beforeEach(() => {
  resetTree()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  resetSearch()
  resetFind()
  clearCommands()
  removeCommands = registerDefaultCommands()
  uninstallKeys = installKeybindings(document, 'other')
})

afterEach(() => {
  uninstallKeys?.()
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  removeCommands?.()
  clearCommands()
  setHost(undefined)
  resetTree()
  resetSearch()
  resetFind()
})

function paneEl(paneId: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-pane-id="${paneId}"]`)
  if (el === null) throw new Error(`no pane ${paneId}`)
  return el
}

function editorContent(paneId: string): HTMLElement {
  const el = paneEl(paneId).querySelector<HTMLElement>('.cm-content')
  if (el === null) throw new Error(`no .cm-content in ${paneId}`)
  return el
}

function activeTabOf(paneId: string): string {
  const tabId = findPane(workbenchLayout.value, paneId)?.activeTab
  if (tabId === null || tabId === undefined) throw new Error(`no active tab in ${paneId}`)
  return tabId
}

function followerIn(paneId: string): Follower {
  const follower = followerOfTab(activeTabOf(paneId))
  if (follower === undefined) throw new Error(`no follower in ${paneId}`)
  return follower
}

async function pressEscape(target: Element): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    keyCode: 27,
    bubbles: true,
    cancelable: true,
  })
  target.dispatchEvent(event)
  await flush()
  return event
}

describe('Escape in the editor closes Find/Replace (ISC-1438)', () => {
  it('closes Find bar and keeps focus in the editor', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane

    openFind(false)
    await flush()
    expect(findBars.has(paneId)).toBe(true)
    expect(paneEl(paneId).querySelector('[data-find-bar]')).not.toBeNull()

    const content = editorContent(paneId)
    content.focus()
    expect(document.activeElement).toBe(content)

    const event = await pressEscape(content)
    expect(event.defaultPrevented).toBe(true)
    expect(findBars.has(paneId)).toBe(false)
    expect(paneEl(paneId).querySelector('[data-find-bar]')).toBeNull()
    expect(document.activeElement).toBe(content)
  })

  it('closes Find+Replace bar and keeps focus in the editor', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane

    openFind(true)
    await flush()
    expect(findBars.get(paneId)?.replace).toBe(true)
    expect(paneEl(paneId).querySelector('[data-replace-input]')).not.toBeNull()

    const content = editorContent(paneId)
    content.focus()

    const event = await pressEscape(content)
    expect(event.defaultPrevented).toBe(true)
    expect(findBars.has(paneId)).toBe(false)
    expect(paneEl(paneId).querySelector('[data-find-bar]')).toBeNull()
    expect(document.activeElement).toBe(content)
  })

  it('closes only the Find bar of the pane where Escape was pressed', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneA = workbenchLayout.value.activePane
    openFind(false)
    await flush()

    splitActivePane('row')
    await flush()
    const paneB = workbenchLayout.value.activePane
    await openPath('/work/b.md')
    await flush()
    openFind(false)
    await flush()

    expect(findBars.has(paneA)).toBe(true)
    expect(findBars.has(paneB)).toBe(true)

    focusPane(paneA)
    await flush()
    const contentA = editorContent(paneA)
    contentA.focus()

    await pressEscape(contentA)
    expect(findBars.has(paneA)).toBe(false)
    expect(findBars.has(paneB)).toBe(true)
    expect(document.activeElement).toBe(contentA)
  })

  it('closes Find bar in Reading view when focus is in the editor', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    setTabView(activeTabOf(paneId), 'reading')
    await flush()

    openFind(false)
    await flush()
    expect(findBars.has(paneId)).toBe(true)

    const content = editorContent(paneId)
    content.focus()
    expect(document.activeElement).toBe(content)

    const event = await pressEscape(content)
    expect(event.defaultPrevented).toBe(true)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(content)
  })

  it('closes Find bar in Reading view even if focus is on the scroller inside the editor host', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    setTabView(activeTabOf(paneId), 'reading')
    await flush()

    openFind(false)
    await flush()
    expect(findBars.has(paneId)).toBe(true)

    const scroller = paneEl(paneId).querySelector<HTMLElement>('.cm-scroller')
    if (scroller === null) throw new Error('no scroller')
    scroller.tabIndex = -1
    scroller.focus()

    const event = await pressEscape(scroller)
    expect(event.defaultPrevented).toBe(true)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(editorContent(paneId))
  })
})

describe('layered Escape precedence with Find open (ISC-1439)', () => {
  it('collapses range selection first, then closes Find on the second Escape', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    const follower = followerIn(paneId)

    openFind(false)
    await flush()
    follower.dispatch({ selection: EditorSelection.single(0, 5) })
    await flush()

    const content = editorContent(paneId)
    content.focus()

    await pressEscape(content)
    expect(follower.state.selection.main.empty).toBe(true)
    expect(findBars.has(paneId)).toBe(true)

    await pressEscape(content)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(content)
  })

  it('collapses multi-selection first, then closes Find on the second Escape', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    const follower = followerIn(paneId)

    openFind(false)
    await flush()
    follower.dispatch({
      effects: StateEffect.appendConfig.of(EditorState.allowMultipleSelections.of(true)),
    })
    follower.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(6)]),
    })
    await flush()
    expect(follower.state.selection.ranges).toHaveLength(2)

    const content = editorContent(paneId)
    content.focus()

    await pressEscape(content)
    expect(follower.state.selection.ranges).toHaveLength(1)
    expect(findBars.has(paneId)).toBe(true)

    await pressEscape(content)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(content)
  })

  it('deselects a selected image/diagram block first, then closes Find on the second Escape', async () => {
    await mountApp()
    await openPath('/work/image.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    const follower = followerIn(paneId)
    const text = follower.state.doc.toString()
    const from = text.indexOf('![alt]')
    const to = from + '![alt](photo.png)'.length

    openFind(false)
    await flush()
    follower.dispatch({
      selection: EditorSelection.cursor(0),
      effects: selectImage.of({ from, to }),
    })
    await flush()
    expect(selectedImageOf(follower.state)).toEqual({ from, to })

    const content = editorContent(paneId)
    content.focus()

    await pressEscape(content)
    expect(selectedImageOf(follower.state)).toBeNull()
    expect(findBars.has(paneId)).toBe(true)

    await pressEscape(content)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(content)
  })

  it('exits diagram source editing first, deselects diagram second, and closes Find third', async () => {
    await mountApp()
    await openPath('/work/diagram.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    const follower = followerIn(paneId)
    const text = follower.state.doc.toString()
    const from = text.indexOf('```mermaid')
    const to = from + DIAGRAM_FENCE.length
    const inside = text.indexOf('flowchart')

    openFind(false)
    await flush()
    follower.dispatch({ selection: EditorSelection.cursor(inside) })
    await flush()
    expect(selectedImageOf(follower.state)).toBeNull()

    const content = editorContent(paneId)
    content.focus()

    // 1st Escape: exits diagram source and selects the drawn diagram; Find stays open.
    await pressEscape(content)
    expect(selectedImageOf(follower.state)).toEqual({ from, to })
    expect(findBars.has(paneId)).toBe(true)

    // 2nd Escape: deselects the diagram; Find stays open.
    await pressEscape(content)
    expect(selectedImageOf(follower.state)).toBeNull()
    expect(findBars.has(paneId)).toBe(true)

    // 3rd Escape: closes Find and keeps focus in the editor.
    await pressEscape(content)
    expect(findBars.has(paneId)).toBe(false)
    expect(document.activeElement).toBe(content)
  })

  it('closes Find before dismissing folder-search marks, then dismisses marks on the second Escape', async () => {
    await mountApp()
    await runCommand(COMMAND_IDS.findInFolders)
    await until(() => document.querySelector('[data-search-input]') !== null)
    const searchInput = document.querySelector<HTMLInputElement>('[data-search-input]')
    if (searchInput === null) throw new Error('no search input')
    searchInput.value = 'needle'
    searchInput.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    searchInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    await flush()

    const hitRow = document.querySelector<HTMLElement>('[data-search-hit]')
    if (hitRow === null) throw new Error('no search hit')
    hitRow.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    await flush()

    const paneId = workbenchLayout.value.activePane
    const follower = followerIn(paneId)
    expect(searchHitsOf(follower.state).length).toBeGreaterThan(0)

    openFind(false)
    await flush()
    expect(findBars.has(paneId)).toBe(true)

    const content = editorContent(paneId)
    content.focus()

    // 1st Escape: closes Find while folder-search marks remain.
    await pressEscape(content)
    expect(findBars.has(paneId)).toBe(false)
    expect(searchHitsOf(follower.state).length).toBeGreaterThan(0)

    // 2nd Escape: dismisses folder-search marks.
    await pressEscape(content)
    expect(searchHitsOf(follower.state)).toEqual([])
  })

  it('leaves Escape behavior unchanged when Find is not open', async () => {
    await mountApp()
    await openPath('/work/a.md')
    await flush()
    const paneId = workbenchLayout.value.activePane
    const content = editorContent(paneId)
    content.focus()

    const event = await pressEscape(content)
    expect(event.defaultPrevented).toBe(false)
  })
})
