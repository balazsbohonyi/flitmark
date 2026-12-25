/**
 * Whether a place is inside a fold, for the modules the fold layer is built from. The layer gives its
 * folds through a facet here, so that asking does not import the layer back.
 */
import { Facet, type EditorState } from '@codemirror/state'

type Folds = (state: EditorState) => readonly { readonly from: number; readonly to: number }[]

export const foldSource = Facet.define<Folds>()

/** True when `pos` is after the start of a fold and before its end. */
export function insideFold(state: EditorState, pos: number): boolean {
  return state
    .facet(foldSource)
    .some((folds) => folds(state).some((fold) => fold.from < pos && pos < fold.to))
}
