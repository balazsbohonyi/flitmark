import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { looksLikeUrl } from './format'
import { htmlToMarkdown } from './htmlToMarkdown'
import { imageSink, insertImages, pastedImageFiles } from './imagePaste'
import { pasteRebaseContext, rebaseMarkdownLinks, sourcePathForPaste } from './rebasePaste'

/**
 * Pasting a picture (a screenshot, or files copied in Explorer) saves it next to the document and
 * inserts a link to it (P9-T1, `imagePaste.ts`).
 *
 * Pasting a web address over selected text makes a link: `[selected](address)`.
 *
 * Pasting semantic HTML from a browser or docs converts it safely via an inert `DOMParser` into
 * Markdown (ISC-1725 to ISC-1728), skipping code blocks, inline code, and code-editor clipboard
 * payloads. Anything else pastes as CodeMirror always does.
 *
 * This replaces `@codemirror/lang-markdown`'s own handler (switched off in `markdownSupport`),
 * which changes read-only documents and takes text with spaces as an address. Its check that the
 * selection is plain text is kept.
 */

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

/** Syntax a link cannot wrap: code, other links, images, HTML, markers. From lang-markdown. */
const NOT_PLAIN = /code|horizontalrule|html|link|comment|processing|escape|entity|image|mark|url/i

/** True when the selection is plain text that no syntax node starts or ends inside of. */
function selectsPlainText(state: EditorState, from: number, to: number): boolean {
  let plain = true
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (node.from > from || NOT_PLAIN.test(node.name)) plain = false
    },
    leave: (node) => {
      if (node.to < to) plain = false
    },
  })
  return plain
}

/** True when `from..to` sits inside a fenced/indented code block, inline code, or empty `` `|` ``. */
function inCodeForPaste(state: EditorState, from: number, to: number): boolean {
  if (
    from === to &&
    from > 0 &&
    to < state.doc.length &&
    state.doc.sliceString(from - 1, from) === '`' &&
    state.doc.sliceString(to, to + 1) === '`'
  ) {
    return true
  }
  const tree = ensureSyntaxTree(state, to, 50) ?? syntaxTree(state)
  const check = (pos: number, bias: -1 | 1): boolean => {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, bias); node; node = node.parent) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
      if (node.name === 'InlineCode' && node.from < pos && pos < node.to) return true
    }
    return false
  }
  return check(from, 1) || check(to, -1)
}

/** The link a paste of `text` over the selection makes, or null when it is an ordinary paste. */
export function pasteAsLink(state: EditorState, text: string): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const range = state.selection.main
  if (range.empty || !looksLikeUrl(text)) return null
  const selected = state.sliceDoc(range.from, range.to)
  // A paste over several lines, or across syntax (an address the parser already marks as one
  // included), is a plain paste.
  if (selected.includes('\n')) return null
  if (!selectsPlainText(state, range.from, range.to)) return null
  const insert = `[${selected}](${text.trim()})`
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + insert.length },
    scrollIntoView: true,
    userEvent: 'input.paste',
  }
}

/** Converts clipboard HTML into a Markdown paste transaction, or null when plain paste should run. */
export function pasteHtmlAsMarkdown(state: EditorState, html: string): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const range = state.selection.main
  if (inCodeForPaste(state, range.from, range.to)) return null
  const markdown = htmlToMarkdown(html)
  if (markdown === null) return null
  return {
    changes: { from: range.from, to: range.to, insert: markdown },
    selection: EditorSelection.cursor(range.from + markdown.length),
    scrollIntoView: true,
    userEvent: 'input.paste',
  }
}

/** The paste handler for a view. */
export function smartPaste(): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      if (view.state.readOnly) return false
      const sink = view.state.facet(imageSink)
      if (sink !== null) {
        const images = pastedImageFiles(event.clipboardData)
        if (images.length > 0) {
          event.preventDefault()
          void insertImages(view, sink, images)
          return true
        }
      }
      const text = event.clipboardData?.getData('text/plain') ?? ''
      const linkSpec = pasteAsLink(view.state, text)
      if (linkSpec !== null) {
        event.preventDefault()
        view.dispatch(linkSpec)
        return true
      }
      const rebaseCtx = view.state.facet(pasteRebaseContext)
      if (
        rebaseCtx !== null &&
        text !== '' &&
        view.state.selection.ranges.length === 1 &&
        !inCodeForPaste(view.state, view.state.selection.main.from, view.state.selection.main.to)
      ) {
        const fromPath = sourcePathForPaste(text)
        const toPath = rebaseCtx.path()
        if (fromPath !== null && toPath !== '') {
          const rebased = rebaseMarkdownLinks(text, fromPath, toPath)
          if (rebased.count > 0) {
            event.preventDefault()
            const normalized = rebased.text.replace(/\r\n?/g, '\n')
            const range = view.state.selection.main
            view.dispatch({
              changes: { from: range.from, to: range.to, insert: normalized },
              selection: EditorSelection.cursor(range.from + normalized.length),
              scrollIntoView: true,
              userEvent: 'input.paste',
            })
            rebaseCtx.onRebased?.(rebased.count)
            return true
          }
        }
      }
      const types = event.clipboardData?.types ?? []
      if (!types.includes('vscode-editor-data')) {
        const html = event.clipboardData?.getData('text/html') ?? ''
        if (html !== '') {
          const htmlSpec = pasteHtmlAsMarkdown(view.state, html)
          if (htmlSpec !== null) {
            event.preventDefault()
            view.dispatch(htmlSpec)
            return true
          }
        }
      }
      return false
    },
  })
}
