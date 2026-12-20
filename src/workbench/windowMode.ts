import { computed, readonly, ref } from 'vue'
import { getHost } from '@/platform'

/**
 * Window display mode (P9.3-T81):
 * - `normal`: standard framed workbench.
 * - `fullscreen` (F11): OS fullscreen, hides title bar, keeps sidebar/activity bar/status bar and
 *   `ui.menuBar: visible` menu bar (Compact mode reveals menu bar temporarily on Alt+letter).
 * - `zen` (Shift+F11): OS fullscreen distraction-free mode, hides title bar, menu bar, sidebar,
 *   activity bar, status bar, and all pane tab strips (leaving active tab contents and separators).
 */
export type WindowMode = 'normal' | 'fullscreen' | 'zen'

const mode = ref<WindowMode>('normal')

export const windowMode = readonly(mode)

export const isFullscreen = computed(() => mode.value === 'fullscreen')
export const isZen = computed(() => mode.value === 'zen')

export async function setWindowMode(next: WindowMode): Promise<void> {
  const previous = mode.value
  mode.value = next
  try {
    const host = await getHost()
    await host.windowControls.setFullscreen(next !== 'normal')
  } catch (error: unknown) {
    mode.value = previous
    console.error('Could not change fullscreen state', error)
  }
}

/** Toggles Full Screen mode directly (switches out of Zen into Full Screen if in Zen). */
export function toggleFullScreen(): Promise<void> {
  return setWindowMode(mode.value === 'fullscreen' ? 'normal' : 'fullscreen')
}

/** Toggles Distraction Free / Zen mode directly (switches out of Full Screen into Zen if needed). */
export function toggleZenMode(): Promise<void> {
  return setWindowMode(mode.value === 'zen' ? 'normal' : 'zen')
}

/** Resets window mode to normal. For tests. */
export function resetWindowMode(): void {
  mode.value = 'normal'
}
