import { OVERSCAN } from '@/features/tree/model'

/**
 * Which rows of a long list are drawn, for lists whose rows have different heights. Pure, so the
 * rules are tested without a screen. Lists with one row height use `visibleWindow` of the tree.
 */

/** Where each row starts, and after the last row where the list ends. */
export function rowTops(heights: readonly number[]): number[] {
  const tops = [0]
  let at = 0
  for (const height of heights) {
    at += height
    tops.push(at)
  }
  return tops
}

/** The row that holds a height in the list: the last one that starts at or above it. */
function rowAt(tops: readonly number[], y: number): number {
  let low = 0
  let high = tops.length - 2
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((tops[middle] ?? Infinity) <= y) low = middle
    else high = middle - 1
  }
  return low
}

/**
 * The rows to draw, `start` up to and without `end`: those on screen and a few on each side. A
 * scroll position past the end, left over from a longer list, counts as the end of this one.
 */
export function rowsInView(
  tops: readonly number[],
  scrollTop: number,
  viewportHeight: number,
): { readonly start: number; readonly end: number } {
  const total = tops.length - 1
  if (total <= 0) return { start: 0, end: 0 }
  const end = tops[total] ?? 0
  const top = Math.min(Math.max(0, scrollTop), Math.max(0, end - viewportHeight))
  return {
    start: Math.max(0, rowAt(tops, top) - OVERSCAN),
    end: Math.min(total, rowAt(tops, top + Math.max(0, viewportHeight)) + 1 + OVERSCAN),
  }
}
