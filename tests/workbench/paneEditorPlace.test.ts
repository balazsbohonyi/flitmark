// @vitest-environment jsdom
/**
 * A pane given other room keeps its place (P9.2-T46 follow-up). In the real window a pane made much
 * narrower by a maximize and then wide again kept a viewport worked out for the old width: lines
 * drawn above the screen, no minimap, an empty page until the next scroll. The editors are told
 * before the panes change size and again once they have, and measure again then. jsdom has no
 * layout, so the size the view reports is set by hand.
 */
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openPath, followerOfTab, resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { holdPlaces, PaneEditor, putPlacesBack } from '@/workbench/paneEditor'
import { resetWorkbench } from '@/workbench/store'

beforeEach(() => {
  if (!('getClientRects' in Range.prototype)) {
    Object.assign(Range.prototype, { getClientRects: () => [] })
  }
  setHost(createMockHost({ files: { 'C:/n/a.md': '# A\n\ntext\n' } }))
  resetWorkbench()
  resetDocuments()
})

afterEach(() => {
  document.body.replaceChildren()
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
  vi.restoreAllMocks()
})

/** Waits until the view has run every measurement asked for so far, however long that takes. */
const measured = (view: EditorView): Promise<void> =>
  new Promise((resolve) => {
    view.requestMeasure({
      read: () => null,
      write: () => {
        resolve()
      },
    })
  })

/**
 * How often `act` asks the view to measure before it returns. The editor measures on its own while
 * it starts, on a busy machine long after it is shown. Nothing else runs during `act`, so those
 * calls are never counted, and there is nothing to wait for.
 */
function measuresAskedBy(view: EditorView, act: () => void): number {
  const spy = vi.spyOn(view, 'requestMeasure')
  act()
  const asked = spy.mock.calls.length
  spy.mockRestore()
  return asked
}

async function shown(): Promise<{ pane: PaneEditor; view: EditorView }> {
  const tab = await openPath('C:/n/a.md')
  const parent = document.createElement('div')
  document.body.append(parent)
  const pane = new PaneEditor(parent)
  const follower = followerOfTab(tab)
  if (follower === undefined) throw new Error('no document')
  pane.show(follower)
  const view = pane.view
  if (view === undefined) throw new Error('no view')
  await measured(view)
  return { pane, view }
}

/** Records every value given to the `white-space` of an element's style, in order. */
function recordWhiteSpace(element: HTMLElement): string[] {
  const given: string[] = []
  let value = element.style.whiteSpace
  Object.defineProperty(element.style, 'whiteSpace', {
    configurable: true,
    get: () => value,
    set: (next: string) => {
      value = next
      given.push(next)
    },
  })
  return given
}

function resize(pane: PaneEditor, side: 'clientWidth' | 'clientHeight', value: number): void {
  const view = pane.view
  if (view === undefined) throw new Error('no view')
  Object.defineProperty(view.scrollDOM, side, { configurable: true, value })
}
const widen = (pane: PaneEditor, width: number): void => {
  resize(pane, 'clientWidth', width)
}
const heighten = (pane: PaneEditor, height: number): void => {
  resize(pane, 'clientHeight', height)
}

describe('an editor whose pane changed size', () => {
  it('measures again once the room is other than it was', async () => {
    // The tests that expect no measurement look only at what is asked at once. This one holds that
    // the measurement is asked at once, so they would not miss it.
    const { pane, view } = await shown()
    widen(pane, 600)
    holdPlaces()
    widen(pane, 150)
    expect(measuresAskedBy(view, putPlacesBack)).toBeGreaterThan(0)
    // A new width also has the heights worked out again, which asks for a measurement of its own. A
    // new height does not.
    holdPlaces()
    heighten(pane, 120)
    expect(measuresAskedBy(view, putPlacesBack)).toBeGreaterThan(0)
    pane.destroy()
  })

  it('works the heights out again for a new width, and leaves the white-space of the content as it was', async () => {
    const { pane, view } = await shown()
    const content = view.contentDOM
    content.style.whiteSpace = 'pre-wrap'
    const seen = recordWhiteSpace(content)
    widen(pane, 600)
    holdPlaces()
    widen(pane, 150)
    putPlacesBack()
    await measured(view)
    // It was flipped to `pre` for one pass of the view's measure loop, and put back.
    expect(seen).toContain('pre')
    expect(content.style.whiteSpace).toBe('pre-wrap')
    pane.destroy()
  })

  it('does not keep the content flipped when two settlings come before the view measures', async () => {
    // Real window: a maximize makes the panes settle twice in a frame (the layout, then the sizes the
    // splitter reports). The second flip read the first one's `pre` as the white-space to go back to,
    // so the pane stopped wrapping for good, with the wrap setting still on.
    const { pane, view } = await shown()
    const content = view.contentDOM
    const seen = recordWhiteSpace(content)
    widen(pane, 600)
    holdPlaces()
    widen(pane, 150)
    putPlacesBack()
    putPlacesBack()
    await measured(view)
    expect(content.style.whiteSpace).toBe('')
    expect(seen.filter((value) => value === 'pre')).toHaveLength(1)
    // And the next change of width flips and restores as before.
    widen(pane, 600)
    putPlacesBack()
    await measured(view)
    expect(content.style.whiteSpace).toBe('')
    pane.destroy()
  })

  it('does not flip it when only the height changed', async () => {
    const { pane, view } = await shown()
    const seen = recordWhiteSpace(view.contentDOM)
    widen(pane, 600)
    holdPlaces()
    heighten(pane, 120)
    putPlacesBack()
    await measured(view)
    expect(seen).not.toContain('pre')
    pane.destroy()
  })

  it('leaves an editor alone when its pane kept its size', async () => {
    const { pane, view } = await shown()
    widen(pane, 600)
    holdPlaces()
    expect(measuresAskedBy(view, putPlacesBack)).toBe(0)
    pane.destroy()
  })

  it('does nothing without a note taken first, and nothing after the editor is gone', async () => {
    const { pane, view } = await shown()
    widen(pane, 600)
    expect(measuresAskedBy(view, putPlacesBack)).toBe(0)
    holdPlaces()
    widen(pane, 150)
    pane.destroy()
    expect(measuresAskedBy(view, putPlacesBack)).toBe(0)
  })
})
