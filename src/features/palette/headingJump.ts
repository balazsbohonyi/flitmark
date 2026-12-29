import { followerOfTab } from '@/documents/store'
import { jumpSpec, positionOf } from '@/editor/goToLine'
import { revealMarkEffect } from '@/editor/revealMark'
import { findPane } from '@/workbench/splitTree'
import { workbenchLayout } from '@/workbench/store'

/** Live preview jump while browsing in-file headings (`@` in Ctrl+P), restorable on Escape. */
export interface HeadingJump {
  /** Previews the heading at 1-based `line` (auto-opening folds and showing reveal mark). */
  preview(line: number): void
  /** Commits the jump to 1-based `line`. */
  commit(line: number): void
  /** Restores caret and scroll to where they were before the first preview jump. */
  cancel(): void
}

/** Starts a live heading jump session for the active tab, or null when no text tab is active. */
export function startHeadingJump(): HeadingJump | null {
  const layout = workbenchLayout.value
  const tab = findPane(layout, layout.activePane)?.activeTab ?? null
  const follower = tab === null ? undefined : followerOfTab(tab)
  if (follower === undefined) return null
  const selection = follower.state.selection
  const scroll = follower.view?.scrollSnapshot()
  let moved = false

  const go = (lineNumber: number): void => {
    const target = { line: lineNumber, column: 1 }
    moved = true
    follower.dispatch(jumpSpec(follower.state, target))
    const line = follower.state.doc.lineAt(positionOf(follower.state.doc, target))
    follower.dispatch({
      effects: revealMarkEffect.of({ from: line.from, to: line.to, dismissOnEscape: true }),
    })
  }

  return {
    preview: go,
    commit: go,
    cancel() {
      if (!moved) return
      const end = follower.state.doc.length
      follower.dispatch({
        selection: {
          anchor: Math.min(selection.main.anchor, end),
          head: Math.min(selection.main.head, end),
        },
        ...(scroll === undefined ? {} : { effects: scroll }),
      })
    },
  }
}
