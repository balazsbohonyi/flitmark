// @vitest-environment jsdom
// ISC-1780, ISC-1781: Ctrl+Shift+Click links to adjacent split.
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { followLinkFrom, pendingLink } from '@/documents/links'
import { documentOfTab, followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { createState } from '@/editor/create'
import {
  followKeysHeld,
  followPress,
  isFollowGesture,
  isSplitFollowGesture,
  linkNavigation,
  type LinkHit,
} from '@/editor/links'
import { livePreview } from '@/editor/livePreview'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { findPane, paneOfTab, panesOf } from '@/workbench/splitTree'
import { resetWorkbench, selectTab, splitActivePane, workbenchLayout } from '@/workbench/store'

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

describe('split-follow gesture detection (ISC-1781)', () => {
  const event = (init: MouseEventInit) => new MouseEvent('mousedown', init)

  it('distinguishes Ctrl+Click from Ctrl+Shift+Click and Cmd+Shift+Click', () => {
    expect(isSplitFollowGesture(event({ ctrlKey: true, shiftKey: true, button: 0 }))).toBe(true)
    expect(isSplitFollowGesture(event({ metaKey: true, shiftKey: true, button: 0 }))).toBe(true)
    expect(isSplitFollowGesture(event({ ctrlKey: true, button: 0 }))).toBe(false)
    expect(
      isSplitFollowGesture(event({ ctrlKey: true, shiftKey: true, altKey: true, button: 0 })),
    ).toBe(false)
    expect(isSplitFollowGesture(event({ ctrlKey: true, shiftKey: true, button: 2 }))).toBe(false)
    expect(isFollowGesture(event({ ctrlKey: true, shiftKey: true, button: 0 }))).toBe(false)
    expect(isFollowGesture(event({ ctrlKey: true, button: 0 }))).toBe(true)
  })

  it('holds pointer cursor keys for both Ctrl and Ctrl+Shift without Alt', () => {
    expect(followKeysHeld({ ctrlKey: true, metaKey: false, shiftKey: false, altKey: false })).toBe(
      true,
    )
    expect(followKeysHeld({ ctrlKey: true, metaKey: false, shiftKey: true, altKey: false })).toBe(
      true,
    )
    expect(followKeysHeld({ ctrlKey: false, metaKey: true, shiftKey: true, altKey: false })).toBe(
      true,
    )
    expect(followKeysHeld({ ctrlKey: true, metaKey: false, shiftKey: true, altKey: true })).toBe(
      false,
    )
    expect(followKeysHeld({ ctrlKey: false, metaKey: false, shiftKey: true, altKey: false })).toBe(
      false,
    )
  })
})

describe('Ctrl+Shift+Click in editor, tables, HTML blocks and linked images (ISC-1780)', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('sets split: true on editor text Ctrl+Shift+Click and keeps Ctrl+Click unset', () => {
    const hits: LinkHit[] = []
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createState('Go [there](b.md#part) now.', [linkNavigation((hit) => hits.push(hit))]),
      parent,
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 5000)
    view.posAtCoords = () => 5

    view.contentDOM.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    )
    view.contentDOM.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ctrlKey: true,
        shiftKey: true,
      }),
    )

    expect(hits).toHaveLength(2)
    expect(hits[0]?.split).toBeUndefined()
    expect(hits[1]?.split).toBe(true)
    expect(hits[1]?.href).toBe('b.md#part')
    view.destroy()
  })

  it('sets split: true via followPress for GFM tables and linked images', () => {
    const hits: LinkHit[] = []
    const doc = '[![badge](pic.png)](b.md#section)'
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createState(doc, [linkNavigation((hit) => hits.push(hit))]),
      parent,
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 5000)

    const ev = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ctrlKey: true,
      shiftKey: true,
    })
    expect(followPress(view, ev, 2)).toBe(true)
    expect(ev.defaultPrevented).toBe(true)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.href).toBe('b.md#section')
    expect(hits[0]?.split).toBe(true)
    view.destroy()
  })

  it('sets split: true on Ctrl+Shift+Click inside a rendered HTML block link', () => {
    const hits: LinkHit[] = []
    const doc = 'top\n\n<div><a href="b.md#html">Open HTML</a></div>\n\nbottom\n'
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createState(doc, [livePreview(), linkNavigation((hit) => hits.push(hit))]),
      parent,
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 5000)
    const anchor = view.dom.querySelector<HTMLElement>('.cm-md-html-block [data-href]')
    expect(anchor).not.toBeNull()
    anchor!.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ctrlKey: true,
        shiftKey: true,
      }),
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]?.href).toBe('b.md#html')
    expect(hits[0]?.split).toBe(true)
    view.destroy()
  })
})

describe('adjacent split routing through the store (ISC-1780)', () => {
  let host: MockHost
  const files = {
    'C:/notes/a.md':
      '# A\n\nSee [b](b.md#target) and [c](c.md:4) and [sec](#local).\n\n## Local\n\nbody\n',
    'C:/notes/b.md': '# B\n\nintro\n\n## Target\n\nhere\n',
    'C:/notes/c.md': 'line 1\nline 2\nline 3\nline 4\nline 5\n',
  }

  beforeEach(() => {
    host = createMockHost({ files, roots: ['C:/notes'] })
    setHost(host)
    resetWorkbench()
    resetDocuments()
    pendingLink.value = null
  })

  afterEach(() => {
    setHost(undefined)
  })

  it('splits to the right from a single pane and jumps to #heading', async () => {
    const a = await openPath('C:/notes/a.md')
    expect(panesOf(workbenchLayout.value)).toHaveLength(1)
    const leftPane = paneOfTab(workbenchLayout.value, a)!.id

    await followLinkFrom(a, 'b.md#target', false, { split: true })

    const panes = panesOf(workbenchLayout.value)
    expect(panes).toHaveLength(2)
    expect(panes[0]?.id).toBe(leftPane)
    const rightPane = panes[1]!
    expect(workbenchLayout.value.activePane).toBe(rightPane.id)
    const opened = rightPane.activeTab!
    expect(documentOfTab(opened)?.path).toBe('C:/notes/b.md')
    expect(followerOfTab(opened)?.state.selection.main.head).toBe(
      files['C:/notes/b.md'].indexOf('## Target'),
    )
  })

  it('reuses the right neighbor pane when one already exists without creating a third pane', async () => {
    const a = await openPath('C:/notes/a.md')
    splitActivePane('row')
    const panesBefore = panesOf(workbenchLayout.value)
    expect(panesBefore).toHaveLength(2)
    const leftPane = panesBefore[0]!
    const rightPane = panesBefore[1]!

    // Focus the left pane and Ctrl+Shift+Click a :line link.
    selectTab(a)
    expect(workbenchLayout.value.activePane).toBe(leftPane.id)

    await followLinkFrom(a, 'c.md:4', false, { split: true })

    const panesAfter = panesOf(workbenchLayout.value)
    expect(panesAfter).toHaveLength(2)
    expect(workbenchLayout.value.activePane).toBe(rightPane.id)
    const opened = findPane(workbenchLayout.value, rightPane.id)!.activeTab!
    expect(documentOfTab(opened)?.path).toBe('C:/notes/c.md')
    expect(
      followerOfTab(opened)?.state.doc.lineAt(followerOfTab(opened)!.state.selection.main.head)
        .number,
    ).toBe(4)
  })

  it('reuses the left neighbor pane when the active pane is already rightmost', async () => {
    const a = await openPath('C:/notes/a.md')
    await followLinkFrom(a, 'b.md', false, { split: true })
    const panes = panesOf(workbenchLayout.value)
    expect(panes).toHaveLength(2)
    const leftPane = panes[0]!
    const rightPane = panes[1]!
    const rightTab = rightPane.activeTab!
    expect(workbenchLayout.value.activePane).toBe(rightPane.id)

    // Ctrl+Shift+Click from the rightmost pane -> opens in the left neighbor.
    await followLinkFrom(rightTab, 'c.md#L3', false, { split: true })

    expect(panesOf(workbenchLayout.value)).toHaveLength(2)
    expect(workbenchLayout.value.activePane).toBe(leftPane.id)
    const opened = findPane(workbenchLayout.value, leftPane.id)!.activeTab!
    expect(documentOfTab(opened)?.path).toBe('C:/notes/c.md')
    expect(
      followerOfTab(opened)?.state.doc.lineAt(followerOfTab(opened)!.state.selection.main.head)
        .number,
    ).toBe(3)
  })

  it('opens a same-file #anchor in the adjacent pane on Ctrl+Shift+Click', async () => {
    const a = await openPath('C:/notes/a.md')
    await followLinkFrom(a, '#local', false, { split: true })

    const panes = panesOf(workbenchLayout.value)
    expect(panes).toHaveLength(2)
    const rightTab = panes[1]!.activeTab!
    expect(documentOfTab(rightTab)?.path).toBe('C:/notes/a.md')
    expect(followerOfTab(rightTab)?.state.selection.main.head).toBe(
      files['C:/notes/a.md'].indexOf('## Local'),
    )
  })

  it('does not split for a web URL', async () => {
    const a = await openPath('C:/notes/a.md')
    await followLinkFrom(a, 'https://example.com/docs', false, { split: true })
    expect(panesOf(workbenchLayout.value)).toHaveLength(1)
    expect(host.opened).toEqual(['https://example.com/docs'])
  })
})
