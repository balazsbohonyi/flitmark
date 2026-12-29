// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { followerOfTab, openInActivePane, resetDocuments } from '@/documents/store'
import { revealedRange } from '@/editor/revealMark'
import PaletteHost from '@/features/palette/PaletteHost.vue'
import { closePalette, paletteMode, togglePalette } from '@/features/palette/state'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { clearCommands } from '@/workbench/commands'
import { registerDefaultCommands } from '@/workbench/defaultCommands'
import { findPane } from '@/workbench/splitTree'
import { resetWorkbench, workbenchLayout } from '@/workbench/store'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

let host: MockHost
let app: App | undefined
let root: HTMLElement | undefined
let removeCommands: (() => void) | undefined

async function mountPalette(mode: 'files' | 'fileHeadings' | 'workspaceHeadings'): Promise<void> {
  togglePalette(mode)
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(PaletteHost, { mode })
  app.mount(root)
  await nextTick()
  await settle()
}

async function typeQuery(text: string): Promise<void> {
  const input = root?.querySelector<HTMLInputElement>('[data-palette-input]')
  if (input === null || input === undefined) throw new Error('missing palette input')
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  await settle()
}

function key(k: string): void {
  const input = root?.querySelector<HTMLInputElement>('[data-palette-input]')
  input?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
}

beforeEach(async () => {
  clearCommands()
  resetWorkbench()
  resetDocuments()
  resetTree()
  host = createMockHost({
    roots: ['/ws'],
    files: {
      '/ws/guide.md': [
        '# Overview',
        'Intro line.',
        '',
        '## Installation',
        'Install steps.',
        '',
        '## Configuration',
        'Config text.',
      ].join('\n'),
      '/ws/api.md': ['# API Reference', '## Endpoints', 'Details.'].join('\n'),
    },
  })
  setHost(host)
  await restoreWorkspace([])
  removeCommands = registerDefaultCommands()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  root?.remove()
  root = undefined
  closePalette()
  removeCommands?.()
  removeCommands = undefined
  clearCommands()
  resetWorkbench()
  resetDocuments()
  resetTree()
  setHost(undefined)
})

describe('ISC-1743 & ISC-1744: @, #, >, : prefixes in Ctrl+P and live heading preview', () => {
  it('switches modes via @, #, >, : prefixes and returns to files on backspace', async () => {
    await openInActivePane('/ws/guide.md')
    await mountPalette('files')

    const paletteEl = () => root?.querySelector<HTMLElement>('[data-palette]')
    expect(paletteEl()?.dataset.mode).toBe('files')

    await typeQuery('@')
    expect(paletteEl()?.dataset.mode).toBe('fileHeadings')
    const headingRows = [...(root?.querySelectorAll('[data-palette-row]') ?? [])].map((r) =>
      r.textContent.trim(),
    )
    expect(headingRows.some((t) => t.includes('Installation'))).toBe(true)

    await typeQuery('#end')
    expect(paletteEl()?.dataset.mode).toBe('workspaceHeadings')
    const wsRows = [...(root?.querySelectorAll('[data-palette-row]') ?? [])].map((r) =>
      r.textContent.trim(),
    )
    expect(wsRows.some((t) => t.includes('Endpoints'))).toBe(true)

    await typeQuery('>bold')
    expect(paletteEl()?.dataset.mode).toBe('commands')
    expect(root?.querySelectorAll('[data-palette-row]').length).toBeGreaterThan(0)

    await typeQuery(':4')
    expect(paletteEl()?.dataset.mode).toBe('line')

    await typeQuery('')
    expect(paletteEl()?.dataset.mode).toBe('files')
  })

  it('previews in-file headings as selection moves, restores on Escape, and commits on Enter', async () => {
    const tab = await openInActivePane('/ws/guide.md')
    const follower = followerOfTab(tab)!
    expect(follower.state.doc.lineAt(follower.state.selection.main.head).number).toBe(1)

    await mountPalette('fileHeadings')
    key('ArrowDown')
    await nextTick()
    expect(follower.state.doc.lineAt(follower.state.selection.main.head).number).toBe(4)

    // Unmount without accepting (Escape closes palette) restores original caret line 1.
    key('Escape')
    app?.unmount()
    app = undefined
    await nextTick()
    expect(follower.state.doc.lineAt(follower.state.selection.main.head).number).toBe(1)

    // Reopen and press Enter on the second heading -> commits jump to line 4.
    await mountPalette('fileHeadings')
    key('ArrowDown')
    await nextTick()
    key('Enter')
    await nextTick()
    await settle()
    expect(paletteMode.value).toBeNull()
    expect(follower.state.doc.lineAt(follower.state.selection.main.head).number).toBe(4)
  })

  it('jumps to another file and heading from # workspace headings', async () => {
    await openInActivePane('/ws/guide.md')
    await mountPalette('workspaceHeadings')
    await typeQuery('Endpoints')
    key('Enter')
    await nextTick()
    await settle()
    const pane = findPane(workbenchLayout.value, workbenchLayout.value.activePane)!
    const follower = followerOfTab(pane.activeTab!)!
    expect(follower.state.doc.lineAt(follower.state.selection.main.head).number).toBe(2)
  })

  it('clears the heading jump highlight when pressing Escape in the editor', async () => {
    const tab = await openInActivePane('/ws/guide.md')
    const follower = followerOfTab(tab)!
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({ state: follower.state, parent })
    follower.show(view)
    try {
      await mountPalette('fileHeadings')
      await typeQuery('Config')
      key('Enter')
      await nextTick()
      await settle()
      expect(revealedRange(view.state)).not.toBeNull()

      view.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      expect(revealedRange(view.state)).toBeNull()
    } finally {
      follower.park()
      view.destroy()
      parent.remove()
    }
  })
})
