import type { MenuEntry } from './menuModel'

/**
 * A plain letter pressed in an open dropdown (D59): it runs the item whose letter it is, or opens
 * the submenu, and nothing else. Reka's own typeahead would move the focus to the first label that
 * starts with the letter, so every plain letter is taken here, matching or not.
 *
 * The item is run by a click on its element, which is what Enter does in Reka: the same select
 * path, so the menu closes as for any pick. A disabled item does nothing; a submenu opens as a
 * press of Right on its row does.
 *
 * Put it on the dropdown's content in the capture phase, with the entries of that dropdown.
 */
export function pickByLetter(event: KeyboardEvent, entries: readonly MenuEntry[]): void {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
  const letter = event.key.toLowerCase()
  if (event.key.length !== 1 || letter < 'a' || letter > 'z') return
  event.stopPropagation()
  event.preventDefault()
  if (event.repeat) return
  const entry = entries.find(
    (one) => (one.kind === 'item' || one.kind === 'submenu') && one.mnemonic?.letter === letter,
  )
  if (entry === undefined || !(event.currentTarget instanceof HTMLElement)) return
  const root = event.currentTarget
  if (entry.kind === 'submenu') {
    const row = [...root.querySelectorAll<HTMLElement>('[data-menu-sub]')].find(
      (one) => one.dataset.menuSub === entry.label,
    )
    row?.focus()
    row?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
    )
    return
  }
  if (entry.kind !== 'item' || entry.disabled === true) return
  const row = [...root.querySelectorAll<HTMLElement>('[data-menu-item]')].find(
    (one) => one.dataset.menuItem === entry.id,
  )
  row?.click()
}
