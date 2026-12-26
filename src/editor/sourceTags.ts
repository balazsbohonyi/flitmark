import { Tag, tags as t } from '@lezer/highlight'

/**
 * Sub-tags for Markdown nodes that `@lezer/markdown` groups under shared tags
 * (`t.processingInstruction`, `t.atom`, `t.monospace`), so Source view can style each kind
 * distinctly while `tokenHighlight` still sees their parent tags unchanged.
 *
 * Math sub-tags have no parent tag so `tokenHighlight` leaves math unstyled in Live Preview
 * and Reading view (including when `editor.math` is off). Footnotes have none either: a label nothing
 * defines is plain text there.
 */
export const sourceTags = {
  listMarker: Tag.define(t.processingInstruction),
  taskMarker: Tag.define(t.atom),
  quoteMark: Tag.define(t.processingInstruction),
  inlineCode: Tag.define(t.monospace),
  linkText: Tag.define(t.link),
  linkUrl: Tag.define(t.url),
  marker: Tag.define(t.processingInstruction),
  rule: Tag.define(t.contentSeparator),
  math: Tag.define(),
  mathMark: Tag.define(),
  footnote: Tag.define(),
  footnoteMark: Tag.define(),
} as const
