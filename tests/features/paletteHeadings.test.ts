// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { followerOfTab, openInActivePane, resetDocuments } from '@/documents/store'
import { revealedRange } from '@/editor/revealMark'
import { indexStatus } from '@/features/index/status'
import PaletteHost from '@/features/palette/PaletteHost.vue'
import { closePalette, paletteMode, togglePalette } from '@/features/palette/state'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost } from '@/platform'
import { IDLE_INDEX } from '@/platform/indexStatus'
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
      '/ws/notes.txt': '# Not a heading',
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

const rowTexts = (): string[] =>
  [...(root?.querySelectorAll('[data-palette-row]') ?? [])].map((row) => row.textContent.trim())
const selectedText = (): string =>
  root?.querySelector('[aria-selected="true"]')?.textContent.trim() ?? ''
const note = (part: 'summary' | 'footer'): string =>
  root?.querySelector(`[data-palette-${part}]`)?.textContent.trim() ?? ''
/** Longer than the pause between two looks at a list that is still growing. */
const nextLook = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 350))

async function edited(path: string, text: string): Promise<void> {
  const follower = followerOfTab(await openInActivePane(path))!
  follower.dispatch({ changes: { from: 0, to: follower.state.doc.length, insert: text } })
}

async function caretLineAfterEnter(): Promise<number> {
  key('Enter')
  await nextTick()
  await settle()
  const pane = findPane(workbenchLayout.value, workbenchLayout.value.activePane)!
  const follower = followerOfTab(pane.activeTab!)!
  return follower.state.doc.lineAt(follower.state.selection.main.head).number
}

describe('ISC-1802: # while headings are still being read', () => {
  it('says so instead of "no matches", adds what is found and keeps the selected row', async () => {
    host.headingFilesUnread = 2
    await mountPalette('files')
    await typeQuery('#')
    expect(rowTexts()).toEqual([])
    expect(note('summary')).toBe('Reading headings, 0 of 2 files')

    // The second file sorts before the first in the list.
    host.headingFilesUnread = 1
    await nextLook()
    expect(rowTexts()).toHaveLength(3)
    expect(note('summary')).toBe('')
    expect(note('footer')).toBe('Reading headings, 1 of 2 files')
    key('ArrowDown')
    await nextTick()
    const chosen = selectedText()
    expect(chosen).toContain('Installation')

    host.headingFilesUnread = 0
    await nextLook()
    expect(rowTexts()).toHaveLength(5)
    expect(rowTexts()[0]).toContain('API Reference')
    expect(selectedText()).toBe(chosen)
    expect(note('footer')).toBe('')

    // Everything is read: nothing asks again, and now "no matches" is true.
    const calls = host.headingCalls.length
    await nextLook()
    expect(host.headingCalls).toHaveLength(calls)
    await typeQuery('#zzzz')
    expect(note('summary')).toBe('No workspace heading matches')
  })

  it('keeps the selected row when better matches push it out of the list', async () => {
    const many = Array.from({ length: 60 }, (_, n) => `# A long way to setup ${String(n)}`)
    const better = Array.from({ length: 60 }, (_, n) => `# Setup ${String(n)}`)
    host.files.write('/ws/a-first.md', many.join('\n'))
    host.files.write('/ws/z-last.md', better.join('\n'))
    host.headingFilesUnread = 1
    await mountPalette('files')
    await typeQuery('#setup')
    for (let n = 0; n < 4; n++) key('ArrowDown')
    await nextTick()
    const chosen = selectedText()
    expect(chosen).toContain('A long way to setup')

    host.headingFilesUnread = 0
    await nextLook()
    expect(rowTexts()[0]).toMatch(/^H1Setup/)
    expect(selectedText()).toBe(chosen)
  })

  it('opens a heading before the reading ends', async () => {
    host.headingFilesUnread = 1
    await mountPalette('files')
    await typeQuery('#Config')
    expect(note('footer')).toContain('Reading headings')
    expect(await caretLineAfterEnter()).toBe(7)
  })

  it('stops asking when the mode changes or the picker closes', async () => {
    host.headingFilesUnread = 2
    await mountPalette('files')
    await typeQuery('#')
    await typeQuery('>')
    const calls = host.headingCalls.length
    await nextLook()
    expect(host.headingCalls).toHaveLength(calls)
    await typeQuery('#')
    app?.unmount()
    app = undefined
    await settle()
    const closed = host.headingCalls.length
    await nextLook()
    expect(host.headingCalls).toHaveLength(closed)
  })

  it('looks again when the folders were read again', async () => {
    await mountPalette('workspaceHeadings')
    indexStatus.value = { ...IDLE_INDEX, indexing: true }
    await settle()
    host.withoutEvents(() => host.files.write('/ws/new.md', '# Brand new'))
    indexStatus.value = IDLE_INDEX
    await settle()
    expect(rowTexts().some((text) => text.includes('Brand new'))).toBe(true)
  })
})

describe('ISC-1811: headings past the limits', () => {
  it('says that some are left out, also when nothing matches', async () => {
    host.headingsCut = true
    await mountPalette('workspaceHeadings')
    expect(note('footer')).toBe('Some headings are left out, there are too many')
    await typeQuery('zzzz')
    expect(note('summary')).toBe('No workspace heading matches')
    expect(note('footer')).toBe('Some headings are left out, there are too many')
  })
})

describe('ISC-1805 & ISC-1813: what the page sends for #', () => {
  it('sends one query for the prefix and the unsaved Markdown once, and ends when it closes', async () => {
    await edited('/ws/api.md', '# Unsaved heading')
    await edited('/ws/notes.txt', '# Still not a heading')
    await mountPalette('files')
    expect(host.headingCalls).toEqual([])
    await typeQuery('#')
    expect(host.headingCalls.map((call) => call.call)).toEqual(['begin', 'query'])
    await typeQuery('#uns')
    await typeQuery('@')
    await typeQuery('#unsaved')
    expect(rowTexts()).toHaveLength(1)
    expect(rowTexts()[0]).toContain('Unsaved heading')

    const begins = host.headingCalls.filter((call) => call.call === 'begin')
    expect(begins).toHaveLength(1)
    expect(begins[0]?.buffers.map((buffer) => buffer.text)).toEqual(['# Unsaved heading'])
    app?.unmount()
    app = undefined
    await settle()
    expect(host.headingCalls.at(-1)).toEqual({ call: 'end', session: begins[0]?.session })
  })

  it('sends nothing about headings when # is never typed', async () => {
    await edited('/ws/api.md', '# Unsaved heading')
    await mountPalette('files')
    await typeQuery('api')
    app?.unmount()
    app = undefined
    await settle()
    expect(host.headingCalls).toEqual([])
  })
})

describe('ISC-1814: Enter on a # result', () => {
  it('goes to the heading when it moved', async () => {
    await mountPalette('files')
    await typeQuery('#Endpoints')
    host.withoutEvents(() =>
      host.files.write('/ws/api.md', '# API Reference\n\nNew text.\n\n## Endpoints\n'),
    )
    expect(await caretLineAfterEnter()).toBe(5)
  })

  it('goes to its line when the heading is gone', async () => {
    await mountPalette('files')
    await typeQuery('#Endpoints')
    host.withoutEvents(() => host.files.write('/ws/api.md', '# API Reference\n\nNew text.\n'))
    expect(await caretLineAfterEnter()).toBe(2)
  })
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
