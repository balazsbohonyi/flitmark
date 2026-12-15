import { computed, watch } from 'vue'
import { autoRevealPath, workspaceRoots } from '@/features/tree/store'
import { activeTabId, tabPath } from './tabMenu'

/** The file of the tab the focused pane shows, or null for an untitled document or no tab. */
const activePath = computed(() => {
  const tabId = activeTabId()
  return tabId === null ? null : tabPath(tabId)
})

/**
 * How long the active file must stay put before the tree follows it. A held Ctrl+PageDown steps a
 * tab about every 33 ms, and a reveal per step (select, scroll, redraw the rows) cost 8 ms at the
 * median and 20 ms at p95 on a 75-row tree, with spikes of 60 ms (measured with the sidebar open and
 * the setting on and off). The steps then queued up and the app seemed frozen, so the tree waits for
 * the stop and reveals once. A tab click shows its row this much later.
 */
export const AUTO_REVEAL_DELAY_MS = 100

/**
 * Keeps the file tree on the file of the active tab (`workspace.autoReveal`, P9.3-T38), as VS Code's
 * `explorer.autoReveal` does. It runs when the active file changes, which a tab click, a tab cycle,
 * an opened or closed file and a move to another pane all do, and when the open folders change, so
 * a restored session reaches the tree once its folders are open. A change waits `delayMs` for the
 * next one (P9.3-T47), so tabs stepped through quickly reveal only the file they stop on; 0 reveals
 * at once. Whether the setting is on is read by the tree each time, so turning it on reveals
 * nothing until the next change.
 */
export function startAutoReveal(delayMs = AUTO_REVEAL_DELAY_MS): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const reveal = (): void => {
    timer = undefined
    void autoRevealPath(activePath.value)
  }
  const stop = watch(
    [activePath, workspaceRoots],
    () => {
      if (timer !== undefined) clearTimeout(timer)
      if (delayMs > 0) timer = setTimeout(reveal, delayMs)
      else reveal()
    },
    { immediate: true },
  )
  return () => {
    stop()
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
}
