/** The heights of blocks before they are drawn, in px, shared by the widgets and the minimap. */

/** The height of a display formula with the room around it, in px, before it is drawn. */
const MATH_HEIGHT = 56
/** The height a further line of TeX adds to that guess, in px. */
const MATH_LINE = 28

export const guessMathHeight = (lines: number): number =>
  MATH_HEIGHT + Math.max(0, lines - 1) * MATH_LINE

/**
 * The height of a table, from how many rows of text each of its rows takes (the header first), the
 * size of the body text and the height of a line of it. The numbers are the table's styles
 * (`theme.ts`): text of 0.95em, 0.5em above and below in a cell and 0.55em in the header, lines of
 * 1px, and 0.45em around the table.
 */
export function guessTableHeight(rows: readonly number[], size: number, line: number): number {
  const text = 0.95
  const around = 0.9 * size
  const header = 0.1 * text * size + 1
  return rows.reduce((sum, count) => sum + count * text * line + text * size + 1, around + header)
}

/** The size of a footnote's text, times the body's. */
export const FOOTNOTE_SCALE = 0.85
