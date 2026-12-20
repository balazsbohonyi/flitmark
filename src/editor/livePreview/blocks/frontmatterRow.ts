/**
 * The row above an open frontmatter (P9.3-T90). The block layer draws the collapsed block and holds
 * only widgets that stand in place of text; this row stands beside the text and takes none of it,
 * so it has a field of its own, and nothing that asks the block layer what is drawn (the caret's
 * steps into a block, drops, rescans) has to leave it out.
 */
import { StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { isReading, revealRanges } from '../../readingView'
import { frontmatterEnd, landingAfterFrontmatter } from '../frontmatter'
import { touchesRange } from './scan'
import { FrontmatterWidget } from './widgets'

function rowOf(state: EditorState): DecorationSet {
  const end = frontmatterEnd(state.doc)
  if (end === null || !touchesRange(revealRanges(state), 0, end)) return Decoration.none
  // With no line after the block there is nowhere for the caret to go, so a press could not close it.
  if (landingAfterFrontmatter(state.doc) === null) return Decoration.none
  const widget = new FrontmatterWidget(state.doc.sliceString(0, end), 'open')
  return Decoration.set(Decoration.widget({ widget, block: true, side: -1 }).range(0))
}

export const frontmatterRow = StateField.define<DecorationSet>({
  create: rowOf,
  update(row, tr) {
    const same =
      !tr.docChanged &&
      tr.startState.selection.eq(tr.newSelection) &&
      isReading(tr.startState) === isReading(tr.state)
    return same ? row : rowOf(tr.state)
  },
  provide: (field) => EditorView.decorations.from(field),
})

/** True while the row stands above an open frontmatter. */
export function frontmatterRowShown(state: EditorState): boolean {
  return (state.field(frontmatterRow, false)?.size ?? 0) > 0
}
