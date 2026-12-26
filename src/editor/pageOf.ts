/**
 * A part of a document drawn by an editor of its own: the footnotes at the end of reading view
 * (`livePreview/footnoteList.ts`). What such a part shows can depend on the whole document (the number
 * of a footnote, what a link's label is defined as), so its state says which page it is a part of, and
 * those questions are answered from there.
 */
import { Facet, type EditorState } from '@codemirror/state'

export interface Page {
  /** The document as it is now. */
  readonly state: () => EditorState
  /** Where in the document the text at `pos` of the part comes from. */
  readonly place: (pos: number) => number
}

/** The page the state is a part of. Null for a document. */
export const pageOf = Facet.define<Page, Page | null>({ combine: (values) => values[0] ?? null })
