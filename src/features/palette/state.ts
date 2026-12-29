import { nextTick, ref } from 'vue'
import { menuOrigin } from '@/shell/menuState'

/**
 * Which picker is open: the file picker (Ctrl+P), the command palette (Ctrl+Shift+P), the theme
 * list that Switch Theme opens or the Go to line box (Ctrl+G). This module is all the rest of the
 * app knows of them; the pickers themselves load the first time one opens.
 */
export type PaletteMode =
  'files' | 'commands' | 'themes' | 'line' | 'fileHeadings' | 'workspaceHeadings'

export const paletteMode = ref<PaletteMode | null>(null)

/** What had focus when the picker opened, so closing it can give focus back. */
let openedFrom: HTMLElement | null = null

/**
 * What the picker that closed a moment ago was opened from. A command chosen in the command palette
 * opens the next picker in the same tick, while focus is still in the palette's own box; that box
 * is about to go, so the next picker takes this origin and not the box.
 */
let justClosedFrom: HTMLElement | null = null

/** The ids of the two commands that open a picker. The command palette does not list them. */
export const PALETTE_COMMAND_IDS: ReadonlySet<string> = new Set([
  'file.quickOpen',
  'view.commandPalette',
])

/** The commands whose keys still work while a picker is open: each one closes it or switches. */
export const PICKER_KEY_IDS: ReadonlySet<string> = new Set([
  ...PALETTE_COMMAND_IDS,
  'navigate.goToLine',
  'navigate.goToHeading',
  'navigate.goToWorkspaceHeading',
  'view.switchTheme',
])

/**
 * Opens a picker. Asking for the one that is already open closes it, as pressing its key again
 * does; asking for the other one switches to it.
 */
export function togglePalette(mode: PaletteMode): void {
  if (paletteMode.value === mode) {
    closePalette()
    return
  }
  if (paletteMode.value === null) openedFrom = pickerOrigin()
  paletteMode.value = mode
}

/**
 * Where focus goes back to when what opens now closes: the element that has focus, or, when that is
 * the box of a picker which is closing (a command chosen there opened this), the one that picker
 * was opened from. Null when the focus is on nothing.
 */
export function pickerOrigin(): HTMLElement | null {
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-palette]') !== null) {
    return justClosedFrom
  }
  // A command chosen in the menu opens this while the focus is still on a menu row, and that row
  // is about to go: the place to give back is where the menu was opened from.
  if (active instanceof HTMLElement && active.closest('[data-menu-content]') !== null) {
    return menuOrigin()
  }
  return active instanceof HTMLElement && active !== document.body ? active : null
}

/**
 * Closes the picker and, unless something else took focus meanwhile (opening a file does, because
 * the editor focuses itself), puts focus back where it was.
 */
export function closePalette(): void {
  if (paletteMode.value === null) return
  paletteMode.value = null
  const back = openedFrom
  openedFrom = null
  justClosedFrom = back
  void nextTick(() => {
    justClosedFrom = null
    const now = document.activeElement
    if (now !== null && now !== document.body) return
    if (back?.isConnected === true) back.focus()
  })
}
