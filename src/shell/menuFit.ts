/**
 * How the menu bar folds when it is narrower than its menus (P9.3-T53). The bar measures the width
 * it may use and the width of each name once, and this decides how many names stay in the bar; the
 * rest go into a trailing `…` menu.
 */

/** The name of the trailing menu that holds the folded ones. */
export const MORE_MENU = '…'

/** The classes of a menu name in the bar. The hidden ruler uses them too, so it measures the same box. */
export const MENU_TRIGGER_CLASS =
  'rounded-none px-2.5 py-0 text-[length:var(--text-chrome)] font-normal text-titlebar-foreground'

/**
 * How many of the menus stay in the bar. All of them when they fit, or when nothing has been
 * measured yet (a width of zero: no layout, as in a test without one). Otherwise as many from the
 * left as leave room for the `…` name, and never fewer than one, so File is always there.
 */
export function fitCount(available: number, widths: readonly number[], more: number): number {
  if (available <= 0 || widths.length === 0 || widths.some((width) => !(width > 0))) {
    return widths.length
  }
  const total = widths.reduce((sum, width) => sum + width, 0)
  if (total <= available) return widths.length
  let used = more
  let count = 0
  for (const width of widths) {
    if (used + width > available) break
    used += width
    count++
  }
  return Math.max(count, 1)
}
