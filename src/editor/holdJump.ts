import { EditorView } from '@codemirror/view'

/** How long after a jump the page may still change under it, in ms: headings are read, pictures load. */
export const HOLD_MS = 1000

/** What the reader does that means the page is theirs again. */
const TAKES_OVER = ['wheel', 'pointerdown', 'touchstart'] as const

/** The room at the top of the view that something lies over, such as the sticky headings. */
function coveredTop(view: EditorView): number {
  const tops = view.state.facet(EditorView.scrollMargins).map((of) => of(view)?.top ?? 0)
  return Math.max(0, ...tops)
}

/**
 * Keeps the place a jump went to at the top of the view while the page settles. CodeMirror works a
 * jump out once, from what is known then: right after a tab is shown the sticky headings are not
 * there yet, and they came to lie over the line. The page also grew by a line or two once it was
 * drawn, so a jump near its end stopped short, with the line below the bottom edge.
 *
 * The jump is made again each time the page's height or the covered room changes. It ends after
 * `HOLD_MS`, or as soon as the reader scrolls, presses or types, or the caret goes elsewhere.
 * Call it after the caret is at `pos` and the scroll was asked for. Returns the way to end it.
 */
export function holdJump(view: EditorView, pos: number): () => void {
  const { doc, selection } = view.state
  const page = view.dom.ownerDocument
  const until = performance.now() + HOLD_MS
  const now = (): string => `${String(view.scrollDOM.scrollHeight)} ${String(coveredTop(view))}`
  let seen = now()
  let frame = 0
  const end = (): void => {
    cancelAnimationFrame(frame)
    for (const type of TAKES_OVER) page.removeEventListener(type, end, true)
    view.dom.removeEventListener('keydown', end, true)
  }
  const look = (): void => {
    const moved = view.state.doc !== doc || !view.state.selection.eq(selection)
    if (moved || !view.dom.isConnected || performance.now() > until) {
      end()
      return
    }
    const before = seen
    seen = now()
    if (seen !== before) {
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) })
    }
    frame = requestAnimationFrame(look)
  }
  for (const type of TAKES_OVER) page.addEventListener(type, end, { capture: true, passive: true })
  view.dom.addEventListener('keydown', end, true)
  frame = requestAnimationFrame(look)
  return end
}
