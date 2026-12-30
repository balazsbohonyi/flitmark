// @vitest-environment jsdom
// ISC-1840: a jump keeps its line in view while the page settles. jsdom has no layout, so the tests
// change the height of the page and the room the sticky headings take, and see where it scrolls.
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import type { Follower } from '@/documents/follower'
import { HOLD_MS } from '@/editor/holdJump'
import { StateEffect } from '@codemirror/state'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { resetWorkbench } from '@/workbench/store'

const LINES = Array.from({ length: 60 }, (_, n) => `Line ${String(n)}`).join('\n')
const AT = 300

let view: EditorView
let height: number
let covered: number
/** The places the view was told to scroll to. */
let scrolls: number[]

const frames = async (count: number): Promise<void> => {
  for (let n = 0; n < count; n++) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
}

async function follower(path: string): Promise<Follower> {
  const found = followerOfTab(await openPath(path))
  if (found === undefined) throw new Error('no follower')
  // The room something lies over at the top, as the sticky headings report theirs.
  found.reconfigure(
    StateEffect.appendConfig.of(EditorView.scrollMargins.of(() => ({ top: covered }))),
  )
  return found
}

beforeEach(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  setHost(createMockHost({ files: { 'C:/notes/a.md': LINES, 'C:/notes/b.md': LINES } }))
  resetWorkbench()
  resetDocuments()
  height = 1000
  covered = 0
  scrolls = []
  const parent = document.createElement('div')
  document.body.append(parent)
  view = new EditorView({ parent })
  Object.defineProperty(view.scrollDOM, 'scrollHeight', { get: () => height })
  const dispatch = view.dispatch.bind(view)
  view.dispatch = ((...specs: Parameters<EditorView['dispatch']>) => {
    for (const spec of specs) {
      for (const effect of 'effects' in spec ? [spec.effects].flat() : []) {
        const to = effect?.value as { range?: { head: number }; y?: string } | null
        if (to?.range !== undefined && to.y === 'start') scrolls.push(to.range.head)
      }
    }
    dispatch(...specs)
  }) as EditorView['dispatch']
})

afterEach(() => {
  vi.restoreAllMocks()
  view.destroy()
  document.body.replaceChildren()
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
})

describe('ISC-1840: a jump holds its place while the page settles', () => {
  it('goes there again when the page grows, or headings come to lie over its top', async () => {
    const a = await follower('C:/notes/a.md')
    a.reveal(AT)
    a.show(view)
    expect(scrolls).toEqual([AT])
    await frames(3)
    expect(scrolls).toEqual([AT])
    height = 1052
    await frames(3)
    expect(scrolls).toEqual([AT, AT])
    covered = 60
    await frames(3)
    expect(scrolls).toEqual([AT, AT, AT])
    a.park()
  })

  it('does the same for a jump inside the tab on screen, and only for the last one', async () => {
    const a = await follower('C:/notes/a.md')
    a.show(view)
    a.reveal(AT)
    a.reveal(40)
    scrolls = []
    height = 1052
    await frames(3)
    expect(scrolls).toEqual([40])
    a.park()
  })

  it.each([
    ['the reader scrolls', () => view.dom.dispatchEvent(new Event('wheel', { bubbles: true }))],
    [
      'the reader presses',
      () => view.dom.dispatchEvent(new Event('pointerdown', { bubbles: true })),
    ],
    [
      'a key is pressed',
      () => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true })),
    ],
    [
      'the caret goes elsewhere',
      () => {
        view.dispatch({ selection: { anchor: 3 } })
      },
    ],
    [
      'the text changes',
      () => {
        view.dispatch({ changes: { from: 0, insert: 'x' } })
      },
    ],
  ])('leaves the page alone once %s', async (_what, act) => {
    const a = await follower('C:/notes/a.md')
    a.show(view)
    a.reveal(AT)
    await frames(2)
    scrolls = []
    act()
    height = 1052
    await frames(3)
    expect(scrolls).toEqual([])
    a.park()
  })

  it('leaves the next tab alone, and ends after a while', async () => {
    const a = await follower('C:/notes/a.md')
    const b = await follower('C:/notes/b.md')
    a.show(view)
    a.reveal(AT)
    a.park()
    b.show(view)
    scrolls = []
    height = 1052
    await frames(3)
    expect(scrolls).toEqual([])
    b.reveal(AT)
    const now = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(now + HOLD_MS + 1)
    await frames(2)
    scrolls = []
    height = 1104
    await frames(3)
    expect(scrolls).toEqual([])
    b.park()
  })
})
