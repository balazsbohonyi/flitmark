/**
 * Pure CodeMirror 6 hit-testing for the themed editor right-click context menu (issue #82).
 *
 * Produces plain JSON-serializable data (`EditorContextSnapshot`) so no CodeMirror objects ever
 * enter Vue reactivity. Detects links (in text, rendered GFM tables, HTML blocks, and linked
 * images), Markdown headings (ATX & Setext, including Reading view), and foldable fenced code
 * blocks, while preserving an existing selection when right-clicking inside it.
 */
import type { EditorView } from '@codemirror/view'
import { githubSlug, headingAnchors, headingText, scanHeadings } from './headingSlug'
import { linkAt } from './links'
import { isReading } from './readingView'
import {
  foldableAtLine,
  foldableContaining,
  hasSectionFolding,
  isSectionFoldedAtLine,
  sectionFoldAtPos,
} from './sectionFold'

export interface EditorContextLink {
  readonly href: string
  /** True when the target is a relative file or `#anchor` rather than an external URI scheme. */
  readonly isLocal: boolean
}

export interface EditorContextHeading {
  /** 1-based line number of the heading text line. */
  readonly line: number
  /** Start offset of the heading line in the document. */
  readonly headerFrom: number
  readonly level: number
  /** Rendered plain text of the heading (Markdown inline markers stripped). */
  readonly text: string
  /** Deduplicated GitHub `#slug` of this heading. */
  readonly slug: string
  readonly foldable: boolean
  readonly folded: boolean
}

export interface EditorContextCodeFence {
  /** 1-based line number of the opening fence. */
  readonly line: number
  /** Start offset of the opening fence line. */
  readonly headerFrom: number
  readonly folded: boolean
}

/** Plain snapshot describing what was right-clicked inside an editor view. */
export interface EditorContextSnapshot {
  readonly isMarkdown: boolean
  readonly isReading: boolean
  readonly isReadOnly: boolean
  readonly hasSelection: boolean
  readonly link: EditorContextLink | null
  readonly heading: EditorContextHeading | null
  readonly codeFence: EditorContextCodeFence | null
}

const ATX_LINE = /^ {0,3}#{1,6}(?:[ \t]|$)/
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/

/**
 * True when `href` is a local relative file path or `#anchor` (eligible for Open Link in Split),
 * and false for external schemes (`http:`, `https:`, `mailto:`, etc.) or protocol-relative URLs.
 */
export function isLocalLinkTarget(href: string): boolean {
  let trimmed = href.trim()
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) {
    trimmed = trimmed.slice(1, -1).trim()
  }
  if (trimmed === '') return false
  if (trimmed.startsWith('//')) return false
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return false
  return true
}

/** Resolves a document position and optional widget link from the clicked DOM target and coords. */
function resolveTarget(
  view: EditorView,
  x: number,
  y: number,
  target: EventTarget | null,
): { readonly pos: number | null; readonly htmlHref: string | null } {
  const el = target instanceof Element ? target : null
  if (el !== null) {
    const htmlLink = el.closest<HTMLElement>('.cm-md-html-block [data-href]')
    if (htmlLink !== null) {
      const shell = htmlLink.closest<HTMLElement>('.cm-md-table-indented, .cm-md-html-block')
      let pos: number | null = null
      if (shell !== null) {
        try {
          pos = view.posAtDOM(shell)
        } catch {
          pos = null
        }
      }
      return { pos, htmlHref: htmlLink.dataset.href ?? null }
    }

    const tableLink = el.closest<HTMLElement>('.cm-md-table [data-link]')
    if (tableLink?.dataset.link !== undefined) {
      const shell = tableLink.closest<HTMLElement>('.cm-md-table-indented, .cm-md-table-wrap')
      if (shell !== null) {
        try {
          const offset = Number(tableLink.dataset.link)
          if (Number.isFinite(offset)) {
            return { pos: view.posAtDOM(shell) + offset, htmlHref: null }
          }
        } catch {
          // Fall through to coordinate hit-testing.
        }
      }
    }

    const picture = el.closest<HTMLElement>('.cm-md-image')
    if (picture !== null) {
      try {
        return { pos: view.posAtDOM(picture), htmlHref: null }
      } catch {
        // Fall through to coordinate hit-testing.
      }
    }
  }

  return { pos: view.posAtCoords({ x, y }), htmlHref: null }
}

/**
 * Inspects what sits at `(x, y)` inside `view` and returns plain context data for the editor's
 * themed right-click menu. In editable mode, preserves an existing selection if the click falls
 * inside it and places the caret at the clicked position otherwise so heading and format actions
 * act on the clicked target.
 */
export function inspectEditorContext(
  view: EditorView,
  x: number,
  y: number,
  target: EventTarget | null,
  isMarkdown: boolean,
): EditorContextSnapshot {
  const { pos, htmlHref } = resolveTarget(view, x, y, target)
  const reading = isReading(view.state)
  const readOnly = view.state.readOnly

  let hasSelection: boolean
  if (reading) {
    const pageSelected =
      typeof document !== 'undefined' && (document.getSelection()?.toString() ?? '') !== ''
    hasSelection = pageSelected || !view.state.selection.main.empty
  } else {
    const main = view.state.selection.main
    if (!main.empty && (pos === null || (pos >= main.from && pos <= main.to))) {
      hasSelection = true
    } else if (pos !== null) {
      view.dispatch({ selection: { anchor: pos } })
      hasSelection = false
    } else {
      hasSelection = !main.empty
    }
  }

  const state = view.state
  const doc = state.doc

  let link: EditorContextLink | null = null
  if (htmlHref !== null && htmlHref !== '') {
    link = { href: htmlHref, isLocal: isLocalLinkTarget(htmlHref) }
  } else if (pos !== null) {
    const hit = linkAt(state, pos)
    if (hit !== null && hit.href !== '') {
      link = { href: hit.href, isLocal: isLocalLinkTarget(hit.href) }
    }
  }

  let heading: EditorContextHeading | null = null
  let codeFence: EditorContextCodeFence | null = null
  const inspectPos = pos ?? state.selection.main.head

  if (isMarkdown && inspectPos >= 0 && inspectPos <= doc.length) {
    const lineObj = doc.lineAt(inspectPos)
    const lineNum = lineObj.number
    const canFold = hasSectionFolding(state)

    const headings = scanHeadings(doc)
    const headingIndex = headings.findIndex((h) => {
      if (h.line === lineNum) return true
      if (h.line + 1 === lineNum) {
        const headingLineText = doc.line(h.line).text
        return !ATX_LINE.test(headingLineText) && SETEXT_UNDERLINE.test(lineObj.text)
      }
      return false
    })

    if (headingIndex >= 0) {
      const hit = headings[headingIndex]
      if (hit !== undefined) {
        const anchors = headingAnchors(doc)
        const text = headingText(hit.text)
        const slug = anchors[headingIndex]?.slug ?? githubSlug(text)
        const folded = canFold && isSectionFoldedAtLine(state, hit.line)
        const foldable = folded || (canFold && foldableAtLine(state, hit.line) !== null)
        heading = {
          line: hit.line,
          headerFrom: hit.from,
          level: hit.level,
          text,
          slug,
          foldable,
          folded,
        }
      }
    } else if (canFold) {
      const directFold = foldableAtLine(state, lineNum)
      if (directFold?.kind === 'code') {
        codeFence = {
          line: directFold.headerLine,
          headerFrom: directFold.headerFrom,
          folded: isSectionFoldedAtLine(state, directFold.headerLine),
        }
      } else {
        const enclosing = foldableContaining(state, inspectPos)
        if (enclosing?.kind === 'code') {
          codeFence = {
            line: enclosing.headerLine,
            headerFrom: enclosing.headerFrom,
            folded: isSectionFoldedAtLine(state, enclosing.headerLine),
          }
        }
      }
    }
  }

  return {
    isMarkdown,
    isReading: reading,
    isReadOnly: readOnly,
    hasSelection,
    link,
    heading,
    codeFence,
  }
}

/** Toggles the fold starting at `headerFrom` in `view`. Returns true when a change was dispatched. */
export function toggleFoldAtHeader(view: EditorView, headerFrom: number): boolean {
  const spec = sectionFoldAtPos(view.state, headerFrom)
  if (spec === null) return false
  view.dispatch(spec)
  return true
}
