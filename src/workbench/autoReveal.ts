import { computed, watch } from 'vue'
import { autoRevealPath, workspaceRoots } from '@/features/tree/store'
import { activeTabId, tabPath } from './tabMenu'

/** The file of the tab the focused pane shows, or null for an untitled document or no tab. */
const activePath = computed(() => {
  const tabId = activeTabId()
  return tabId === null ? null : tabPath(tabId)
})

/**
 * Keeps the file tree on the file of the active tab (`workspace.autoReveal`, P9.3-T38), as VS Code's
 * `explorer.autoReveal` does. It runs when the active file changes, which a tab click, a tab cycle,
 * an opened or closed file and a move to another pane all do, and when the open folders change, so
 * a restored session reaches the tree once its folders are open. Whether the setting is on is read
 * by the tree each time, so turning it on reveals nothing until the next change.
 */
export function startAutoReveal(): () => void {
  return watch([activePath, workspaceRoots], () => void autoRevealPath(activePath.value), {
    immediate: true,
  })
}
