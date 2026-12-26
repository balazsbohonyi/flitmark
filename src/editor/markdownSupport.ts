import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import type { Extension } from '@codemirror/state'
import { styleTags } from '@lezer/highlight'
import { codeLanguage } from './codeLanguages'
import { footnoteMarkdown } from './footnoteParser'
import { mathMarkdown, trackOpenMath } from './mathParser'
import { noteParsed } from './parseProgress'
import { sourceTags } from './sourceTags'

export { sourceTags }

/**
 * The Markdown parser every document uses, tests included. `markdown()` on its own is CommonMark,
 * which has no strikethrough, tables or task lists (tests/editor/markdownSupport.test.ts pins
 * that); the GFM base adds them. The parser decides what the live-preview layer can see, so there
 * is one place to change it. Fenced code is parsed by the language its fence names, loaded the
 * first time it is seen (`codeLanguages.ts`).
 *
 * The package's own paste-a-URL-as-link handler is off: it edits a read-only document and takes
 * text with spaces as an address. `paste.ts` does the same job with those checks (P5-T6).
 */
export function markdownSupport(): Extension {
  const support = markdown({
    base: markdownLanguage,
    codeLanguages: codeLanguage,
    pasteURLAsLink: false,
    extensions: [reportProgress, mathMarkdown, footnoteMarkdown, sourceTagging],
  })
  // A `$$` line with no closing line is not math, and the lines below it decide that: an old tree
  // may not lend blocks from the first such line on (mathParser.ts).
  const parser = support.language.parser
  parser.createParse = trackOpenMath(parser.createParse.bind(parser))
  return support
}

/** One extension of the Markdown parser, as `markdown()` takes it. */
type MarkdownExtension = NonNullable<NonNullable<Parameters<typeof markdown>[0]>['extensions']>

const sourceTagging: MarkdownExtension = {
  props: [
    styleTags({
      ListMark: sourceTags.listMarker,
      TaskMarker: sourceTags.taskMarker,
      QuoteMark: sourceTags.quoteMark,
      'InlineCode/...': sourceTags.inlineCode,
      'Link/... Image/...': sourceTags.linkText,
      'URL Autolink': sourceTags.linkUrl,
      'HeaderMark EmphasisMark StrikethroughMark LinkMark CodeMark TableDelimiter':
        sourceTags.marker,
      HorizontalRule: sourceTags.rule,
      'InlineMath MathBlock': sourceTags.math,
      'InlineMathMark MathMark MathInfo': sourceTags.mathMark,
      'FootnoteReference FootnoteLabel': sourceTags.footnote,
      FootnoteMark: sourceTags.footnoteMark,
    }),
  ],
}

/**
 * Tells how far a parse is, for the progress bar. A block rule that reads nothing: the parser asks
 * it at every block it starts. The parse itself says nothing of its place until it ends, because
 * the parsing of code blocks is wrapped around it.
 */
const reportProgress: MarkdownExtension = {
  parseBlock: [
    {
      name: 'ReportProgress',
      before: 'IndentedCode',
      parse(context) {
        noteParsed(context.lineStart)
        return false
      },
    },
  ],
}
