/**
 * The heights of what the preview draws in place of text, for the heights of the minimap
 * (P9.3-T91): diagrams, formulas, HTML blocks and pictures, each as tall as the editor knows it to
 * be or guesses. A table is left to its text, as its rows wrap with the page.
 */
import type { EditorState } from '@codemirror/state'
import { frontmatterEnd } from './livePreview/frontmatter'
import { blockField } from './livePreview/blocks/field'
import { frontmatterRowShown } from './livePreview/blocks/frontmatterRow'
import { closedFolds } from './livePreview/folds/field'
import { closedSectionFolds } from './sectionFold'
import { footnotesHidden } from './livePreview/footnoteList'
import { SvgBlockWidget } from './livePreview/blocks/svgBlock'
import { FrontmatterWidget, ImageWidget, type BlockWidget } from './livePreview/blocks/widgets'
import type { BlockHeight } from './minimapHeights'

/** How far into the text the blocks are known, as the parser has come. */
export const blocksKnownTo = (state: EditorState): number =>
  state.field(blockField, false)?.parsedTo ?? 0

/** The blocks drawn from `from` to `to` in a text column `column` wide; `pictures` asks for those only. */
export function blocksIn(
  state: EditorState,
  column: number,
  from: number,
  to: number,
  pictures = false,
): BlockHeight[] {
  const found: BlockHeight[] = []
  const { doc } = state
  state.field(blockField, false)?.set.between(from, to, (start, end, decoration) => {
    const widget = (decoration.spec as { widget: BlockWidget }).widget
    if (widget.kind === 'table' || widget.kind === 'frontmatter') return
    const picture = widget instanceof ImageWidget || widget instanceof SvgBlockWidget
    if (pictures && !picture) return
    if (widget instanceof ImageWidget && !widget.block) return
    const height = (picture ? widget.inColumn(column) : widget).estimatedHeight
    if (height < 0) return
    found.push({ first: doc.lineAt(start).number, last: doc.lineAt(end).number, height })
  })
  return found
}

/**
 * The lines of each closed fold, as tall as its title: from the line of the title to the last hidden
 * one. Where the title is source, at the caret, only the lines under it are gone.
 */
export function foldHeights(state: EditorState): BlockHeight[] {
  const { doc } = state
  const raw: BlockHeight[] = [
    ...closedFolds(state).flatMap(({ at, from, to, title }): BlockHeight[] => {
      const last = doc.lineAt(to).number
      const first = title === null ? doc.lineAt(from).number + 1 : doc.lineAt(at).number
      return first > last ? [] : [{ first, last, height: title?.estimatedHeight ?? 0 }]
    }),
    ...closedSectionFolds(state).flatMap(({ from, to }): BlockHeight[] => {
      const first = doc.lineAt(from).number + 1
      const last = doc.lineAt(to).number
      return first > last ? [] : [{ first, last, height: 0 }]
    }),
  ]
  if (raw.length <= 1) return raw
  raw.sort((a, b) => a.first - b.first || b.last - a.last)
  const out: BlockHeight[] = []
  let covered = 0
  for (const item of raw) {
    if (item.last <= covered) continue
    const first = Math.max(item.first, covered + 1)
    out.push({ first, last: item.last, height: first === item.first ? item.height : 0 })
    covered = item.last
  }
  return out
}

/**
 * The lines of the footnotes that reading view lists at the end, which are gone, and the list itself,
 * `height` tall. It belongs to the last lines: those of the footnotes there, or else the last one, as
 * tall as `lineOf` says.
 */
export function footnoteHeights(
  state: EditorState,
  height: number,
  lineOf: (line: number) => number,
): BlockHeight[] {
  const hidden = footnotesHidden(state)
  if (hidden.length === 0) return []
  const { doc } = state
  const found = hidden.map(({ from, to }) => ({
    first: doc.lineAt(from).number,
    last: doc.lineAt(to).number,
    height: to === doc.length ? height : 0,
  }))
  if (found.at(-1)?.last === doc.lines) return found
  return [...found, { first: doc.lines, last: doc.lines, height: height + lineOf(doc.lines) }]
}

/** The frontmatter as it stands: a row, its lines under a row, or nothing at all. */
export function frontmatterIn(state: EditorState, line: number): BlockHeight[] {
  const end = frontmatterEnd(state.doc)
  if (end === null) return []
  const last = state.doc.lineAt(end).number
  let drawn: FrontmatterWidget | undefined
  state.field(blockField, false)?.set.between(0, 0, (_from, _to, decoration) => {
    const widget = (decoration.spec as { widget: BlockWidget }).widget
    if (widget instanceof FrontmatterWidget) drawn = widget
  })
  if (drawn !== undefined) return [{ first: 1, last, height: drawn.estimatedHeight }]
  const row = frontmatterRowShown(state) ? new FrontmatterWidget('', 'open').estimatedHeight : 0
  return [
    { first: 1, last: 1, height: line + row },
    { first: 2, last, height: (last - 1) * line },
  ]
}
