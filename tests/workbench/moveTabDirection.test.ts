// @vitest-environment jsdom
/**
 * Directional tab movement (P9.3-T72, ISC-1434 to ISC-1437): spatial neighbor lookup in
 * `splitTree.ts`, store actions `canMoveActiveTab` / `moveActiveTab`, and end-to-end keyboard
 * dispatch for `Mod+Alt+ArrowLeft/Right/Up/Down`.
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/platform', () => ({
  getHost: () => Promise.resolve({ windowControls: { close: vi.fn(() => Promise.resolve()) } }),
}))

import { appKeys } from '@/editor/appKeys'
import {
  clearCommands,
  isCommandEnabled,
  runCommand,
  setKeybindingOverrides,
  shortcutLabel,
} from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { editorFocusRequest } from '@/workbench/focus'
import { installKeybindings } from '@/workbench/keyboard'
import {
  adjacentPane,
  createLayout,
  findPane,
  openTab,
  panesOf,
  setSizes,
  splitPane,
  validateLayout,
  type Layout,
} from '@/workbench/splitTree'
import {
  canMoveActiveTab,
  focusPane,
  moveActiveTab,
  resetWorkbench,
  selectTab,
  splitActivePane,
  tabTitle,
  toggleMaximize,
  workbenchLayout,
} from '@/workbench/store'
import { openNewTab } from '../helpers/tabs'

let target: EventTarget
let removeKeybindings: () => void
let removeCommands: () => void

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function shape(layout: Layout): string {
  const walk = (node: Layout['root']): string =>
    node.kind === 'split'
      ? `${node.direction}(${node.children.map(walk).join(' ')})`
      : `[${node.tabs.map(tabTitle).join(',')}]`
  return walk(layout.root)
}

function keydown(props: Record<string, unknown>, on: EventTarget = target): Event {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: '',
    code: '',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...props,
  })
  on.dispatchEvent(event)
  return event
}

beforeEach(() => {
  clearCommands()
  setKeybindingOverrides({})
  resetWorkbench()
  target = new EventTarget()
  removeCommands = registerDefaultCommands()
  removeKeybindings = installKeybindings(target, 'other')
})

afterEach(() => {
  removeKeybindings()
  removeCommands()
  clearCommands()
  setKeybindingOverrides({})
  resetWorkbench()
})

describe('adjacentPane spatial lookup', () => {
  it('returns null for a single pane or an unknown pane id', () => {
    const layout = createLayout()
    expect(adjacentPane(layout, 'p1', 'left')).toBeNull()
    expect(adjacentPane(layout, 'p1', 'right')).toBeNull()
    expect(adjacentPane(layout, 'p1', 'up')).toBeNull()
    expect(adjacentPane(layout, 'p1', 'down')).toBeNull()
    expect(adjacentPane(layout, 'p999', 'right')).toBeNull()
  })

  it('finds neighbors across horizontal and vertical splits by closest gap', () => {
    // Three panes in a row: p1 | p2 | p4
    let layout = openTab(createLayout(), 't1')
    layout = splitPane(layout, 'p1', 'row', 'after', ['t2'])
    const middle = layout.activePane
    layout = splitPane(layout, middle, 'row', 'after', ['t3'])
    const right = layout.activePane

    expect(adjacentPane(layout, 'p1', 'right')).toBe(middle)
    expect(adjacentPane(layout, 'p1', 'left')).toBeNull()
    expect(adjacentPane(layout, middle, 'left')).toBe('p1')
    expect(adjacentPane(layout, middle, 'right')).toBe(right)
    expect(adjacentPane(layout, right, 'left')).toBe(middle)
    expect(adjacentPane(layout, right, 'right')).toBeNull()
    expect(adjacentPane(layout, middle, 'up')).toBeNull()
    expect(adjacentPane(layout, middle, 'down')).toBeNull()

    // Three panes in a column: p1 / p2 / p4
    let col = openTab(createLayout(), 't1')
    col = splitPane(col, 'p1', 'column', 'after', ['t2'])
    const midRow = col.activePane
    col = splitPane(col, midRow, 'column', 'after', ['t3'])
    const bottom = col.activePane

    expect(adjacentPane(col, 'p1', 'down')).toBe(midRow)
    expect(adjacentPane(col, 'p1', 'up')).toBeNull()
    expect(adjacentPane(col, midRow, 'up')).toBe('p1')
    expect(adjacentPane(col, midRow, 'down')).toBe(bottom)
    expect(adjacentPane(col, bottom, 'up')).toBe(midRow)
    expect(adjacentPane(col, bottom, 'down')).toBeNull()
  })

  it('handles nested mixed splits, breaking ties by overlap then topmost/leftmost', () => {
    // Left pane p1 beside two stacked right panes: topRight (50%) and bottomRight (50%).
    let layout = openTab(createLayout(), 't1')
    layout = splitPane(layout, 'p1', 'row', 'after', ['t2'])
    const topRight = layout.activePane
    layout = splitPane(layout, topRight, 'column', 'after', ['t3'])
    const bottomRight = layout.activePane

    // Equal overlap (0.5 each) -> topmost wins.
    expect(adjacentPane(layout, 'p1', 'right')).toBe(topRight)
    expect(adjacentPane(layout, topRight, 'down')).toBe(bottomRight)
    expect(adjacentPane(layout, bottomRight, 'up')).toBe(topRight)
    expect(adjacentPane(layout, topRight, 'left')).toBe('p1')
    expect(adjacentPane(layout, bottomRight, 'left')).toBe('p1')
    expect(adjacentPane(layout, topRight, 'right')).toBeNull()
    expect(adjacentPane(layout, bottomRight, 'right')).toBeNull()

    // Give bottomRight 70% height -> largest perpendicular overlap wins over topmost.
    const colSplit =
      layout.root.kind === 'split' && layout.root.children[1]?.kind === 'split'
        ? layout.root.children[1].id
        : ''
    layout = setSizes(layout, colSplit, [30, 70])
    expect(adjacentPane(layout, 'p1', 'right')).toBe(bottomRight)
  })
})

describe('ISC-1435: moving into an existing adjacent pane', () => {
  it('moves the active tab from a multi-tab pane into the neighbor, active and focused', () => {
    const a = openNewTab('a.md')
    const b = openNewTab('b.md')
    const leftPane = workbenchLayout.value.activePane
    splitActivePane('row')
    const rightPane = workbenchLayout.value.activePane
    selectTab(b)
    expect(workbenchLayout.value.activePane).toBe(leftPane)

    const focusBefore = editorFocusRequest.value
    expect(canMoveActiveTab('right')).toBe(true)
    expect(moveActiveTab('right')).toBe(true)

    const after = workbenchLayout.value
    expect(validateLayout(after)).toEqual([])
    expect(after.activePane).toBe(rightPane)
    expect(findPane(after, rightPane)?.activeTab).toBe(b)
    expect(findPane(after, rightPane)?.tabs).toContain(b)
    expect(findPane(after, leftPane)?.tabs).toEqual([a])
    expect(editorFocusRequest.value).toBeGreaterThan(focusBefore)
  })

  it('moves a single tab into an existing neighbor and collapses the emptied source pane', () => {
    openNewTab('a.md')
    const leftPane = workbenchLayout.value.activePane
    splitActivePane('row')
    const rightPane = workbenchLayout.value.activePane
    const rightTab = findPane(workbenchLayout.value, rightPane)?.activeTab ?? ''

    // Right pane has only 1 tab, and leftPane is its neighbor to the left.
    expect(findPane(workbenchLayout.value, rightPane)?.tabs).toHaveLength(1)
    expect(canMoveActiveTab('left')).toBe(true)
    expect(moveActiveTab('left')).toBe(true)

    const after = workbenchLayout.value
    expect(validateLayout(after)).toEqual([])
    expect(panesOf(after)).toHaveLength(1)
    expect(after.activePane).toBe(leftPane)
    expect(findPane(after, leftPane)?.activeTab).toBe(rightTab)
    expect(shape(after)).toBe('[a.md,a.md]')
  })

  it('keeps maximized layouts valid when moving a tab to an existing neighbor', () => {
    openNewTab('a.md')
    openNewTab('b.md')
    const leftPane = workbenchLayout.value.activePane
    splitActivePane('row')
    const rightPane = workbenchLayout.value.activePane
    focusPane(leftPane)
    toggleMaximize(leftPane)
    expect(workbenchLayout.value.maximized?.paneId).toBe(leftPane)

    expect(moveActiveTab('right')).toBe(true)
    const after = workbenchLayout.value
    expect(validateLayout(after)).toEqual([])
    expect(after.activePane).toBe(rightPane)
    expect(after.maximized?.paneId).toBe(rightPane)
  })
})

describe('ISC-1436: splitting when no adjacent pane exists and pane has 2+ tabs', () => {
  it('splits on left, right, top and bottom edges and focuses the new pane', () => {
    const cases = [
      { dir: 'left', expected: 'row([b.md] [a.md])' },
      { dir: 'right', expected: 'row([a.md] [b.md])' },
      { dir: 'up', expected: 'column([b.md] [a.md])' },
      { dir: 'down', expected: 'column([a.md] [b.md])' },
    ] as const

    for (const { dir, expected } of cases) {
      resetWorkbench()
      openNewTab('a.md')
      const b = openNewTab('b.md')
      const sourcePane = workbenchLayout.value.activePane
      const focusBefore = editorFocusRequest.value

      expect(canMoveActiveTab(dir)).toBe(true)
      expect(moveActiveTab(dir)).toBe(true)

      const after = workbenchLayout.value
      expect(validateLayout(after)).toEqual([])
      expect(shape(after)).toBe(expected)
      expect(after.activePane).not.toBe(sourcePane)
      expect(findPane(after, after.activePane)?.activeTab).toBe(b)
      expect(editorFocusRequest.value).toBeGreaterThan(focusBefore)
    }
  })

  it('unmaximizes cleanly when splitting from a maximized multi-tab pane with no neighbor', () => {
    openNewTab('a.md')
    const b = openNewTab('b.md')
    const leftPane = workbenchLayout.value.activePane
    splitActivePane('row')
    focusPane(leftPane)
    toggleMaximize(leftPane)
    expect(workbenchLayout.value.maximized?.paneId).toBe(leftPane)

    // No neighbor above leftPane, and leftPane has 2 tabs -> splits top and leaves maximized mode.
    expect(moveActiveTab('up')).toBe(true)
    const after = workbenchLayout.value
    expect(validateLayout(after)).toEqual([])
    expect(after.maximized).toBeUndefined()
    expect(findPane(after, after.activePane)?.activeTab).toBe(b)
  })
})

describe('ISC-1437: no-op on a single-tab or empty pane with no neighbor', () => {
  it('is disabled and leaves layout unchanged on an empty pane', async () => {
    const before = workbenchLayout.value
    for (const dir of ['left', 'right', 'up', 'down'] as const) {
      expect(canMoveActiveTab(dir)).toBe(false)
      expect(moveActiveTab(dir)).toBe(false)
    }
    expect(isCommandEnabled(COMMAND_IDS.moveTabLeft)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabRight)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabUp)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabDown)).toBe(false)
    await expect(runCommand(COMMAND_IDS.moveTabRight)).resolves.toBe(false)
    expect(workbenchLayout.value).toBe(before)
  })

  it('is disabled and leaves layout unchanged on a lone single-tab pane', async () => {
    openNewTab('only.md')
    const before = workbenchLayout.value
    for (const dir of ['left', 'right', 'up', 'down'] as const) {
      expect(canMoveActiveTab(dir)).toBe(false)
      expect(moveActiveTab(dir)).toBe(false)
    }
    expect(isCommandEnabled(COMMAND_IDS.moveTabLeft)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabRight)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabUp)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabDown)).toBe(false)
    await expect(runCommand(COMMAND_IDS.moveTabLeft)).resolves.toBe(false)
    expect(workbenchLayout.value).toBe(before)
  })

  it('is disabled only in directions with no neighbor for a single-tab pane in a split', () => {
    openNewTab('a.md')
    splitActivePane('row')
    // Active pane is the right pane, holding 1 tab. Left has a neighbor; right/up/down do not.
    expect(isCommandEnabled(COMMAND_IDS.moveTabLeft)).toBe(true)
    expect(isCommandEnabled(COMMAND_IDS.moveTabRight)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabUp)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.moveTabDown)).toBe(false)
    const before = workbenchLayout.value
    expect(moveActiveTab('right')).toBe(false)
    expect(workbenchLayout.value).toBe(before)
  })
})

describe('ISC-1434: keyboard dispatch, editor focus and rebinding', () => {
  it('runs all four shortcuts via Ctrl+Alt+Arrow* and prevents default even when disabled', async () => {
    // Disabled on a lone single-tab pane, still prevents default.
    openNewTab('a.md')
    const blocked = keydown({ key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, altKey: true })
    await settle()
    expect(blocked.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('[a.md]')

    // Add a second tab, move right -> splits right; then move left -> merges back.
    openNewTab('b.md')
    const moveRight = keydown({
      key: 'ArrowRight',
      code: 'ArrowRight',
      ctrlKey: true,
      altKey: true,
    })
    await settle()
    expect(moveRight.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('row([a.md] [b.md])')

    const moveLeft = keydown({ key: 'ArrowLeft', code: 'ArrowLeft', ctrlKey: true, altKey: true })
    await settle()
    expect(moveLeft.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('[a.md,b.md]')

    // Move down -> splits down; move up -> merges back.
    const moveDown = keydown({ key: 'ArrowDown', code: 'ArrowDown', ctrlKey: true, altKey: true })
    await settle()
    expect(moveDown.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('column([a.md] [b.md])')

    const moveUp = keydown({ key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true, altKey: true })
    await settle()
    expect(moveUp.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('[a.md,b.md]')
  })

  it('fires Mod+Alt+Arrow* when CodeMirror editor has focus via appKeys', async () => {
    openNewTab('a.md')
    openNewTab('b.md')
    const host = document.createElement('div')
    document.body.append(host)
    const view = new EditorView({
      state: EditorState.create({ doc: 'hello world', extensions: [appKeys] }),
      parent: host,
    })
    try {
      view.focus()
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        code: 'ArrowRight',
        ctrlKey: true,
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
      view.contentDOM.dispatchEvent(event)
      await settle()
      expect(event.defaultPrevented).toBe(true)
      expect(shape(workbenchLayout.value)).toBe('row([a.md] [b.md])')
    } finally {
      view.destroy()
      host.remove()
    }
  })

  it('is rebindable via keybinding overrides', async () => {
    openNewTab('a.md')
    openNewTab('b.md')
    setKeybindingOverrides({ [COMMAND_IDS.moveTabRight]: 'Alt+Shift+L' })
    expect(shortcutLabel(COMMAND_IDS.moveTabRight, 'other')).toBe('Alt+Shift+L')
    const event = keydown({ key: 'L', code: 'KeyL', altKey: true, shiftKey: true })
    await settle()
    expect(event.defaultPrevented).toBe(true)
    expect(shape(workbenchLayout.value)).toBe('row([a.md] [b.md])')
  })
})
