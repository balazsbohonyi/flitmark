import { markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting, syntaxTree } from '@codemirror/language'
import {
  Compartment,
  type EditorState,
  type Extension,
  type Range,
  type StateEffect,
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view'
import { tagHighlighter, tags as t } from '@lezer/highlight'
import { settings } from '@/lib/settings'
import { tokenClassesFor, tokenHighlight } from './highlight'
import { frontmatterEnd } from './livePreview/frontmatter'
import { sourceTags } from './sourceTags'

/**
 * Glow-inspired Markdown Source view highlighting (P9.3-T63, T64).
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
    { tag: [sourceTags.linkText, sourceTags.footnote], class: 'cm-src-link-text' },
    { tag: t.strong, class: 'cm-src-strong' },
    { tag: t.emphasis, class: 'cm-src-emphasis' },
    { tag: t.strikethrough, class: 'cm-src-strikethrough' },
    { tag: sourceTags.linkUrl, class: 'cm-src-link-url' },
    { tag: sourceTags.inlineCode, class: 'cm-src-code' },
    { tag: sourceTags.math, class: 'cm-src-math' },
    { tag: t.comment, class: 'cm-src-comment' },
    { tag: [sourceTags.listMarker, sourceTags.taskMarker], class: 'cm-src-list-marker' },
    {
      tag: [
        sourceTags.marker,
        sourceTags.rule,
        sourceTags.mathMark,
        sourceTags.footnoteMark,
        t.labelName,
      ],
      class: 'cm-src-marker',
    },
  ],
  { scope: markdownLanguage },
)

const CLASS_TO_TOKEN: Readonly<Record<string, string>> = {
  'cm-src-quote': 'source-quote',
  'cm-src-heading': 'source-heading',
  'cm-src-link-text': 'source-link-text',
  'cm-src-strong': 'source-strong',
  'cm-src-emphasis': 'source-emphasis',
  'cm-src-strikethrough': 'source-strikethrough',
  'cm-src-link-url': 'source-link-url',
  'cm-src-code': 'source-code',
  'cm-src-math': 'source-code',
  'cm-src-comment': 'syntax-comment',
  'cm-src-list-marker': 'source-list-marker',
  'cm-src-marker': 'source-marker',
}

/**
 * The same rules as `sourceHighlightStyle`, as bare theme token names for canvas painting in the
 * minimap (`[tokenClasses, sourceTokenClasses]`), scoped to Markdown so fenced code blocks keep
 * `tokenClasses`'s `--syntax-*` tokens.
 */
export const sourceTokenClasses = tagHighlighter(
  sourceHighlightStyle.specs.flatMap((spec) => {
    const token = typeof spec.class === 'string' ? CLASS_TO_TOKEN[spec.class] : undefined
    return token === undefined ? [] : [{ tag: spec.tag, class: token }]
  }),
  ...(sourceHighlightStyle.scope === undefined ? [] : [{ scope: sourceHighlightStyle.scope }]),
)

/**
 * Minimal monochrome Markdown highlighting used in Source view when `editor.coloredMarkdownSource`
 * is off: keeps structural typography and neutral quote/delimiter shades while omitting all
 * chromatic `--syntax-*` rules (including fenced code blocks, HTML tags and task markers).
 */
export const plainSourceHighlightStyle = HighlightStyle.define(
  [
    { tag: t.heading, fontWeight: '650' },
    { tag: t.strong, fontWeight: '700' },
    { tag: t.emphasis, fontStyle: 'italic' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: [t.link, t.url], textDecoration: 'underline', textUnderlineOffset: '2px' },
    { tag: t.quote, color: 'var(--syntax-quote)', fontStyle: 'var(--kind-quote-style, inherit)' },
    {
      tag: [t.processingInstruction, t.contentSeparator, t.labelName],
      color: 'var(--syntax-marker)',
    },
  ],
  { scope: markdownLanguage },
)

/** Minimap token classes matching `plainSourceHighlightStyle`. */
export const plainSourceTokenClasses = tokenClassesFor(plainSourceHighlightStyle)

const frontmatterLine = Decoration.line({ class: 'cm-src-frontmatter' })
const htmlTagDeco = Decoration.mark({ class: 'cm-src-html-tag' })
const htmlAttrNameDeco = Decoration.mark({ class: 'cm-src-html-attr-name' })
const htmlAttrValueDeco = Decoration.mark({ class: 'cm-src-html-attr-value' })
const htmlPunctDeco = Decoration.mark({ class: 'cm-src-html-punctuation' })
const htmlCommentDeco = Decoration.mark({ class: 'cm-src-comment' })

const CLOSE_TAG_RE = /<\/([A-Za-z][A-Za-z0-9:-]*)\s*>/y
const OPEN_TAG_START_RE = /<([A-Za-z][A-Za-z0-9:-]*)(?=[\s/>])/y
const ATTR_NAME_RE = /[^\s"'<>/=`]+/y
const EQ_RE = /\s*=\s*/y
const UNQUOTED_VAL_RE = /[^\s"'<>=`]+/y
const WS_RE = /\s*/y

/** Tokenizes inline HTML tags and HTML comments inside a Lezer `HTMLTag` or `HTMLBlock` span. */
function scanHtmlTokens(text: string, base: number, out: Range<Decoration>[]): void {
  let i = 0
  while (i < text.length) {
    const lt = text.indexOf('<', i)
    if (lt < 0) break

    if (text.startsWith('<!--', lt)) {
      const close = text.indexOf('-->', lt + 4)
      const end = close >= 0 ? close + 3 : text.length
      out.push(htmlCommentDeco.range(base + lt, base + end))
      i = end
      continue
    }

    if (text.startsWith('</', lt)) {
      CLOSE_TAG_RE.lastIndex = lt
      const closeMatch = CLOSE_TAG_RE.exec(text)
      if (closeMatch !== null) {
        const name = closeMatch[1] ?? ''
        const end = lt + closeMatch[0].length
        out.push(htmlPunctDeco.range(base + lt, base + lt + 2))
        out.push(htmlTagDeco.range(base + lt + 2, base + lt + 2 + name.length))
        out.push(htmlPunctDeco.range(base + end - 1, base + end))
        i = end
        continue
      }
      i = lt + 1
      continue
    }

    OPEN_TAG_START_RE.lastIndex = lt
    const openMatch = OPEN_TAG_START_RE.exec(text)
    if (openMatch === null) {
      i = lt + 1
      continue
    }

    const tagName = openMatch[1] ?? ''
    const pending: Range<Decoration>[] = [
      htmlPunctDeco.range(base + lt, base + lt + 1),
      htmlTagDeco.range(base + lt + 1, base + lt + 1 + tagName.length),
    ]
    let pos = lt + 1 + tagName.length
    let closedAt = -1

    while (pos < text.length) {
      WS_RE.lastIndex = pos
      const ws = WS_RE.exec(text)
      if (ws !== null) pos += ws[0].length
      if (pos >= text.length) break

      if (text.startsWith('/>', pos)) {
        pending.push(htmlPunctDeco.range(base + pos, base + pos + 2))
        closedAt = pos + 2
        break
      }
      if (text[pos] === '>') {
        pending.push(htmlPunctDeco.range(base + pos, base + pos + 1))
        closedAt = pos + 1
        break
      }

      ATTR_NAME_RE.lastIndex = pos
      const attrMatch = ATTR_NAME_RE.exec(text)
      if (attrMatch === null) break
      const attrEnd = pos + attrMatch[0].length
      pending.push(htmlAttrNameDeco.range(base + pos, base + attrEnd))
      pos = attrEnd

      EQ_RE.lastIndex = pos
      const eqMatch = EQ_RE.exec(text)
      if (eqMatch !== null) {
        const eqPos = text.indexOf('=', pos)
        pending.push(htmlPunctDeco.range(base + eqPos, base + eqPos + 1))
        pos += eqMatch[0].length
        if (pos >= text.length) break

        const quote = text[pos]
        if (quote === '"' || quote === "'") {
          const closeQuote = text.indexOf(quote, pos + 1)
          if (closeQuote < 0) break
          pending.push(htmlAttrValueDeco.range(base + pos, base + closeQuote + 1))
          pos = closeQuote + 1
        } else {
          UNQUOTED_VAL_RE.lastIndex = pos
          const valMatch = UNQUOTED_VAL_RE.exec(text)
          if (valMatch === null) break
          pending.push(htmlAttrValueDeco.range(base + pos, base + pos + valMatch[0].length))
          pos += valMatch[0].length
        }
      }
    }

    if (closedAt >= 0) {
      out.push(...pending)
      i = closedAt
    } else {
      i = lt + 1
    }
  }
}

function buildSourceDecorations(view: EditorView): DecorationSet {
  const doc = view.state.doc
  const fmEnd = frontmatterEnd(doc)
  const ranges: Range<Decoration>[] = []

  if (fmEnd !== null) {
    let lastLineFrom = -1
    for (const { from, to } of view.visibleRanges) {
      if (from > fmEnd) continue
      const limit = Math.min(to, fmEnd)
      let pos = doc.lineAt(from).from
      while (pos <= limit) {
        const line = doc.lineAt(pos)
        if (line.from > lastLineFrom) {
          ranges.push(frontmatterLine.range(line.from))
          lastLineFrom = line.from
        }
        if (line.to >= limit) break
        pos = line.to + 1
      }
    }
  }

  const tree = syntaxTree(view.state)
  const seenHtml = new Set<number>()
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (fmEnd !== null && node.to <= fmEnd && node.name !== 'Document') return false
        if (node.name === 'FencedCode' || node.name === 'MathBlock') return false
        if (node.name === 'HTMLTag' || node.name === 'HTMLBlock') {
          if ((fmEnd === null || node.from > fmEnd) && !seenHtml.has(node.from)) {
            seenHtml.add(node.from)
            scanHtmlTokens(doc.sliceString(node.from, node.to), node.from, ranges)
          }
          return false
        }
        return
      },
    })
  }

  return Decoration.set(ranges, true)
}

const sourceDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet

    constructor(view: EditorView) {
      this.decorations = buildSourceDecorations(view)
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildSourceDecorations(update.view)
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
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
    [scope('cm-src-math')]: {
      color: 'var(--source-code)',
    },
    [scope('cm-src-comment')]: {
      color: 'var(--syntax-comment)',
      fontStyle: 'italic',
    },
    [scope('cm-src-html-tag')]: {
      color: 'var(--syntax-keyword)',
      fontWeight: 'var(--kind-keyword-weight, inherit)',
    },
    [scope('cm-src-html-attr-name')]: {
      color: 'var(--syntax-type)',
      fontStyle: 'var(--kind-type-style, inherit)',
    },
    [scope('cm-src-html-attr-value')]: {
      color: 'var(--syntax-string)',
    },
    [scope('cm-src-html-punctuation')]: {
      color: 'var(--syntax-punctuation)',
    },
    [scope('cm-src-list-marker')]: {
      color: 'var(--source-list-marker)',
    },
    [scope('cm-src-marker')]: {
      color: 'var(--source-marker)',
      textDecoration: 'none',
    },
    [`${scope('cm-src-frontmatter')}, ${scope('cm-src-frontmatter')} span`]: {
      color: 'var(--source-marker)',
      fontWeight: 'normal',
      fontStyle: 'normal',
      textDecoration: 'none',
      backgroundColor: 'transparent',
    },
  })
}

const coloredSlot = new Compartment()
const plainExt: Extension = syntaxHighlighting(plainSourceHighlightStyle)
const coloredCache = new Map<string, Extension>()
const views = new Map<EditorView, string>()

function coloredFor(sourceClass: string): Extension {
  let ext = coloredCache.get(sourceClass)
  if (ext === undefined) {
    ext = [
      syntaxHighlighting(tokenHighlight),
      syntaxHighlighting(sourceHighlightStyle),
      sourceDecorations,
      sourceTheme(sourceClass),
    ]
    coloredCache.set(sourceClass, ext)
  }
  return ext
}

function wantedFor(sourceClass: string): Extension {
  return settings.editor.coloredMarkdownSource ? coloredFor(sourceClass) : plainExt
}

function tracker(sourceClass: string): Extension {
  return ViewPlugin.define((view) => {
    views.set(view, sourceClass)
    // Catch up if a parked tab or externally created state mounted while the setting differed.
    if (coloredSlot.get(view.state) !== wantedFor(sourceClass)) {
      queueMicrotask(() => {
        if (!views.has(view)) return
        const effect = sourceHighlightEffect(view.state, sourceClass)
        if (effect !== null) view.dispatch({ effects: effect })
      })
    }
    return {
      destroy() {
        views.delete(view)
      },
    }
  })
}

/** Source-only Markdown highlighting extension, gated live by `editor.coloredMarkdownSource`. */
export function sourceHighlight(
  sourceClass = 'cm-source-mode',
  colored = settings.editor.coloredMarkdownSource,
): Extension {
  return [coloredSlot.of(colored ? coloredFor(sourceClass) : plainExt), tracker(sourceClass)]
}

/** Effect syncing `coloredSlot` with `settings.editor.coloredMarkdownSource`, or null when in sync or absent. */
export function sourceHighlightEffect(
  state: EditorState,
  sourceClass = 'cm-source-mode',
): StateEffect<unknown> | null {
  const current = coloredSlot.get(state)
  if (current === undefined) return null
  const wanted = wantedFor(sourceClass)
  return current === wanted ? null : coloredSlot.reconfigure(wanted)
}

/** Reconfigures every mounted Source view to match `settings.editor.coloredMarkdownSource`. */
export function refreshSourceHighlight(): void {
  for (const [view, sourceClass] of views) {
    const effect = sourceHighlightEffect(view.state, sourceClass)
    if (effect !== null) view.dispatch({ effects: effect })
  }
}

/** True when `state` is a parsed Markdown Source view (colored or monochrome). */
export function hasSourceHighlight(state: EditorState): boolean {
  return coloredSlot.get(state) !== undefined
}

/** True when `state` is a parsed Markdown Source view with `editor.coloredMarkdownSource` active. */
export function isColoredSource(state: EditorState): boolean {
  const current = coloredSlot.get(state)
  return current !== undefined && current !== plainExt
}
