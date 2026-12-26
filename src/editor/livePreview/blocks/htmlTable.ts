/**
 * What an HTML table needs besides its elements (issue #45): the order its parts are shown in, and
 * which of its cells lie on the outer edge. A Markdown table finds those by position, but a cell that
 * covers rows or columns moves the ones after it, so here the cells are laid out on a grid as a
 * browser does it.
 */
import type { HtmlNode } from './htmlModel'

export type HtmlElementNode = Extract<HtmlNode, { type: 'el' }>

/** Where a part of a table is shown, whatever its place in the source. */
const SHOWN_AT: Readonly<Record<string, number>> = { caption: 0, thead: 1, tbody: 2, tfoot: 3 }

function elements(nodes: readonly HtmlNode[]): HtmlElementNode[] {
  return nodes.filter((node) => node.type === 'el')
}

/** The caption, head, bodies and foot of `table`, in the order they are shown. */
export function tableParts(table: HtmlElementNode): HtmlElementNode[] {
  return elements(table.children).sort((a, b) => (SHOWN_AT[a.tag] ?? 2) - (SHOWN_AT[b.tag] ?? 2))
}

/** The rows of `table`, without those of a table inside it. */
export function tableRows(table: HtmlElementNode): HtmlElementNode[] {
  return tableParts(table).flatMap((part) =>
    part.tag === 'caption' ? [] : elements(part.children),
  )
}

/** The classes of the cells on the outer edge of `table`: its top and left lines and its corners. */
export function edgeClasses(table: HtmlElementNode): Map<HtmlElementNode, string[]> {
  const placed: { cell: HtmlElementNode; row: number; left: number; right: number; end: number }[] =
    []
  let row = 0
  for (const part of tableParts(table)) {
    if (part.tag === 'caption') continue
    const rows = elements(part.children)
    const last = row + rows.length
    /** For each column, the row where the cell that covers it ends. */
    const taken: number[] = []
    for (const { children } of rows) {
      let column = 0
      for (const cell of elements(children)) {
        while ((taken[column] ?? 0) > row) column += 1
        const span = cell.look?.rowSpan ?? 1
        const end = span === 0 ? last : Math.min(last, row + span)
        const left = column
        column += cell.look?.colSpan ?? 1
        for (let at = left; at < column; at += 1) taken[at] = end
        placed.push({ cell, row, left, right: column, end })
      }
      row += 1
    }
  }
  const columns = Math.max(0, ...placed.map(({ right }) => right))
  const classes = new Map<HtmlElementNode, string[]>()
  for (const { cell, row: top, left, right, end } of placed) {
    const [up, down, start, stop] = [top === 0, end === row, left === 0, right === columns]
    classes.set(cell, [
      ...(up ? ['cm-md-cell-top'] : []),
      ...(start ? ['cm-md-cell-left'] : []),
      ...(up && start ? ['cm-md-cell-tl'] : []),
      ...(up && stop ? ['cm-md-cell-tr'] : []),
      ...(down && start ? ['cm-md-cell-bl'] : []),
      ...(down && stop ? ['cm-md-cell-br'] : []),
    ])
  }
  return classes
}
