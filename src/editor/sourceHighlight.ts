import { markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { sourceTags } from './sourceTags'

/**
 * Glow-inspired Markdown Source view highlighting (P9.3-T63).
 *
 * Mounted strictly inside `previewMode.ts`'s Source (`off`) compartment and scoped to
 * `.cm-source-mode`, so Live Preview, Reading view and plain-source code tabs never receive
 * `--source-*` styles.
 *
 * Specificity and cascade order matter because `tokenHighlight` stays active on the state for
 * fenced code blocks: the `.cm-editor.cm-source-mode .cm-src-*` rules beat `tokenHighlight`'s
 * single-class rules regardless of style-module order, and rules inside `sourceTheme` are ordered
 * from outer blocks to inner inline spans and delimiters so nested inline constructs win for
 * color while headings keep their bold weight.
 */
export const sourceHighlightStyle = HighlightStyle.define(
  [
    { tag: t.quote, class: 'cm-src-quote' },
    { tag: sourceTags.quoteMark, class: 'cm-src-quote' },
    { tag: t.heading, class: 'cm-src-heading' },
    { tag: sourceTags.linkText, class: 'cm-src-link-text' },
    { tag: t.strong, class: 'cm-src-strong' },
    { tag: t.emphasis, class: 'cm-src-emphasis' },
    { tag: t.strikethrough, class: 'cm-src-strikethrough' },
    { tag: sourceTags.linkUrl, class: 'cm-src-link-url' },
    { tag: sourceTags.inlineCode, class: 'cm-src-code' },
    { tag: [sourceTags.listMarker, sourceTags.taskMarker], class: 'cm-src-list-marker' },
    { tag: [sourceTags.marker, sourceTags.rule, t.labelName], class: 'cm-src-marker' },
  ],
  { scope: markdownLanguage },
)

/** CSS rules for Source view tokens, scoped to `.cm-source-mode`. */
export function sourceTheme(sourceClass = 'cm-source-mode'): Extension {
  const scope = (cls: string): string => `&.${sourceClass} .${cls}`
  return EditorView.baseTheme({
    [scope('cm-src-quote')]: {
      color: 'var(--source-quote)',
      fontStyle: 'italic',
    },
    [scope('cm-src-heading')]: {
      color: 'var(--source-heading)',
      fontWeight: '650',
    },
    [scope('cm-src-link-text')]: {
      color: 'var(--source-link-text)',
      textDecoration: 'none',
    },
    [scope('cm-src-strong')]: {
      color: 'var(--source-strong)',
      fontWeight: '700',
    },
    [scope('cm-src-emphasis')]: {
      color: 'var(--source-emphasis)',
      fontStyle: 'italic',
    },
    [scope('cm-src-strikethrough')]: {
      color: 'var(--source-strikethrough)',
      textDecoration: 'line-through',
    },
    [scope('cm-src-link-url')]: {
      color: 'var(--source-link-url)',
      textDecoration: 'underline',
      textUnderlineOffset: '2px',
    },
    [scope('cm-src-code')]: {
      color: 'var(--source-code)',
      backgroundColor: 'var(--source-code-background)',
      border: 'none',
      padding: '0',
    },
    [scope('cm-src-list-marker')]: {
      color: 'var(--source-list-marker)',
    },
    [scope('cm-src-marker')]: {
      color: 'var(--source-marker)',
      textDecoration: 'none',
    },
  })
}

/** Source-only Markdown highlighting extension. */
export function sourceHighlight(sourceClass = 'cm-source-mode'): Extension {
  return [syntaxHighlighting(sourceHighlightStyle), sourceTheme(sourceClass)]
}
