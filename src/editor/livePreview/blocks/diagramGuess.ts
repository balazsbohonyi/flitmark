/**
 * How tall a diagram that was never drawn is likely to be, in px with the room around it, from its
 * source: its kind and how many lines say something. Fitted to what the gallery fixture's diagrams
 * draw to (P9.3-T91). It is a first guess: the size a diagram came to is remembered and used after.
 */

/** Charts drawn to one height, whatever they hold. */
const FIXED: Readonly<Record<string, number>> = {
  pie: 371,
  quadrantChart: 519,
  xychart: 519,
  radar: 457,
  sankey: 435,
  treemap: 435,
  cynefin: 573,
  wardley: 630,
  railroad: 1000,
}

/** What a kind that grows with its source starts from, and what each line adds. */
const GROWING: Readonly<Record<string, readonly [base: number, line: number]>> = {
  flowchart: [130, 16],
  graph: [130, 16],
  sequenceDiagram: [80, 22],
  classDiagram: [120, 14],
  stateDiagram: [90, 16],
  erDiagram: [80, 20],
  gantt: [130, 8],
  gitGraph: [100, 8],
  mindmap: [95, 8],
  journey: [250, 10],
  agentflow: [100, 28],
  C4Component: [120, 32],
  swimlane: [150, 11],
}

const OTHER: readonly [number, number] = [180, 12]

/** The lines that say something: no front matter, comment or blank one. */
function linesOf(code: string): string[] {
  const lines = code.split('\n').map((line) => line.trim())
  const open = lines.findIndex((line) => line !== '')
  const close = lines[open] === '---' ? lines.indexOf('---', open + 1) : -1
  return lines.slice(close + 1).filter((line) => line !== '' && !line.startsWith('%%'))
}

export function guessDiagramHeight(code: string): number {
  const lines = linesOf(code)
  const kind = /^[A-Za-z0-9]+/.exec(lines[0] ?? '')?.[0] ?? ''
  const fixed = FIXED[kind]
  if (fixed !== undefined) return fixed
  const [base, line] = GROWING[kind] ?? OTHER
  return base + line * lines.length
}
