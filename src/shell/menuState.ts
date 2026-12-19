import { computed, ref } from 'vue'
import { settings } from '@/lib/settings'
import { focusActiveEditor } from '@/workbench/focus'
import { isZen } from '@/workbench/windowMode'

/**
 * Which menu is open: its name, or '' when none is. The menu button, the Open Menu shortcut
 * (Ctrl+.), Alt+letter and the bar itself share it. Whether the bar is on screen is another
 * question: always, with `ui.menuBar: visible`, and in the compact bar exactly while a menu is open.
 */
export const openMenuName = ref('')

/** The menu bar is a row under the title bar that is always there (`ui.menuBar`). */
export const menuBarVisible = computed(() => settings.ui.menuBar === 'visible')

/** The first menu: Ctrl+. and the menu button open the bar on it. */
export const FIRST_MENU = 'File'

/**
 * The letters that open the menus with Alt, and the menus they open (D59): Find is f**i**nd and
 * Format is f**o**rmat, as Sublime does. `menuModel.ts` takes its menu letters from here.
 */
export const ALT_MENUS: readonly { readonly label: string; readonly letter: string }[] = [
  { label: 'File', letter: 'f' },
  { label: 'Edit', letter: 'e' },
  { label: 'Find', letter: 'i' },
  { label: 'View', letter: 'v' },
  { label: 'Go', letter: 'g' },
  { label: 'Format', letter: 'o' },
  { label: 'Tools', letter: 't' },
  { label: 'Help', letter: 'h' },
]

/** Whether the app menu is open, which in the compact bar is whether the bar shows. */
export const menuOpen = computed({
  get: () => openMenuName.value !== '',
  set: (open: boolean) => {
    openMenuName.value = open ? openMenuName.value || FIRST_MENU : ''
  },
})

/** Whether the shortcut opened the menu, which decides where the focus goes when it closes. */
let openedByKey = false

/** What had the focus when a key opened the menu, so closing it can give the focus back there. */
let before: HTMLElement | null = null

/** How long after a key opens the bar a hover is taken for the page laying out under the pointer. */
const HOVER_SETTLE_MS = 250
let hoverHeldUntil = 0

/**
 * True just after a key opened the bar. The bar then appears under a pointer that has not moved,
 * and the browser reports it entering whatever is beneath: that is not the user choosing a menu,
 * so the bar leaves such events alone for a moment.
 */
export function hoverIsSettling(): boolean {
  return performance.now() < hoverHeldUntil
}

/** A key opened the menu: the shortcut or Alt+letter. Remembers what had the focus. */
function openedWithKey(): void {
  hoverHeldUntil = performance.now() + HOVER_SETTLE_MS
  openedByKey = true
  before = document.activeElement instanceof HTMLElement ? document.activeElement : null
}

/** Opens the app menu on File, or closes it when it is open (Ctrl+.). */
export function toggleMenu(): void {
  if (isZen.value) return
  if (!menuOpen.value) {
    openedWithKey()
    openMenuName.value = FIRST_MENU
    return
  }
  // Closing keeps what opening said, so Ctrl+. twice also ends with the focus where it was.
  openMenuName.value = ''
}

/**
 * The menu a key press opens (Alt+letter): the menu of its letter, or undefined when the press is
 * anything else. A press with Ctrl or Meta is never one: AltGr arrives as Ctrl+Alt on some
 * layouts, and Ctrl+Alt+letter has to type its character. Shift is left to the app's own keys.
 */
export function menuForAltKey(
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): string | undefined {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return undefined
  if (event.key.length !== 1) return undefined
  const letter = event.key.toLowerCase()
  return ALT_MENUS.find((menu) => menu.letter === letter)?.label
}

/** Alt+letter: shows the bar with that menu open, or closes it when that menu is the open one. */
export function openMenuByAlt(name: string): void {
  if (isZen.value) return
  if (openMenuName.value === name) {
    openMenuName.value = ''
    return
  }
  if (!menuOpen.value) openedWithKey()
  openMenuName.value = name
}

/**
 * A name in the visible row was opened with the pointer (`origin` is what had the focus before the
 * press) or with a key while the name had the focus.
 */
export function openedInRow(origin: HTMLElement | null): void {
  if (origin !== null) {
    openedByButton(origin)
    return
  }
  openedByKey = true
  before = document.activeElement instanceof HTMLElement ? document.activeElement : null
}

/**
 * The menu was opened with the pointer or a key on its button, not with a shortcut. `origin` is
 * what had the focus before the press, so a picker or dialog a pick opens can give the focus back.
 */
export function openedByButton(origin: HTMLElement | null = null): void {
  openedByKey = false
  before = origin
}

/** True when a key opened the menu: it then gives the focus back, not to the button. */
export function wasOpenedByKey(): boolean {
  return openedByKey
}

/** What had the focus when a key opened the menu, while that is still on the page. */
export function menuOrigin(): HTMLElement | null {
  return before?.isConnected === true && before !== document.body ? before : null
}

/**
 * Gives the focus back after a menu a key opened: to what had it, when that is still on the page
 * and is not the page itself, else to the active editor.
 */
export function returnFocus(): void {
  const target = before
  before = null
  if (target?.isConnected === true && target !== document.body) target.focus()
  else focusActiveEditor()
}
