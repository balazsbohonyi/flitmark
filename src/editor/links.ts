import { syntaxTree } from '@codemirror/language'
import { Facet, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { definitionOf, referenceLabel } from './definitions'
import { footnoteAt } from './footnotes'
import { calloutAtMarker } from './livePreview/callout'
import { htmlLinkAt } from './livePreview/htmlInline'
import { isReading } from './readingView'

/** A node of the syntax tree, typed without a direct `@lezer/common` dependency (as in scan.ts). */
type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

/** A link in the text: where it is, and its target exactly as written (not yet trusted). */
export interface LinkHit {
  readonly from: number
  readonly to: number
  readonly href: string
  /** Where in the same document it leads, for a footnote, which has no address. */
  readonly place?: number
  /** True when the user held Shift with Ctrl/Cmd to open the target in an adjacent split. */
  readonly split?: boolean
}

/** Nodes that carry their own address, so a URL inside them is not a bare URL. */
const ADDRESSED = new Set(['Link', 'Image', 'Autolink', 'LinkReference'])

function childText(state: EditorState, node: SyntaxNode, name: string): string | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) return state.sliceDoc(child.from, child.to)
  }
  return null
}

/** The target a link node points at, or null when it has none (an undefined reference). */
function targetOf(state: EditorState, node: SyntaxNode): string | null {
  switch (node.name) {
    case 'Link': {
      const url = childText(state, node, 'URL')
      if (url !== null) return url
      return definitionOf(state, referenceLabel(state, node))?.target ?? null
    }
    case 'Autolink': {
      const url = childText(state, node, 'URL')
      if (url === null) return null
      // `<a@b.c>` is a mail address with no scheme.
      return !/^[a-z][a-z0-9+.-]*:/i.test(url) && url.includes('@') ? `mailto:${url}` : url
    }
    case 'URL': {
      // A bare URL (GFM). `www.` addresses mean http.
      const url = state.sliceDoc(node.from, node.to)
      if (/^www\./i.test(url)) return `http://${url}`
      if (!/^[a-z][a-z0-9+.-]*:/i.test(url) && url.includes('@')) return `mailto:${url}`
      return url
    }
    default:
      return null
  }
}

/** The link at `pos`, if any: an inline or reference link, an autolink, a bare URL, a footnote or an HTML `<a href>`. */
export function linkAt(state: EditorState, pos: number): LinkHit | null {
  const tree = syntaxTree(state)
  for (const side of [1, -1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      const footnote = footnoteAt(state, node)
      if (footnote !== null)
        return { from: node.from, to: node.to, href: '', place: footnote.leadsTo }
      const isLink =
        node.name === 'Link' ||
        node.name === 'Autolink' ||
        (node.name === 'URL' && (node.parent === null || !ADDRESSED.has(node.parent.name)))
      if (!isLink) continue
      // `[!NOTE]` reads as a link to the parser, and is the marker of a callout.
      if (node.name === 'Link' && calloutAtMarker(state, node) !== null) return null
      const href = targetOf(state, node)
      if (href === null) return null
      return { from: node.from, to: node.to, href }
    }
  }
  // An `<a href>` pair opens as a Markdown link does.
  return htmlLinkAt(state, pos)
}

/**
 * The inline links `[text](target)` that overlap `from` to `to`, with their targets as written.
 * Reference links are left out: only what is written in the link itself is checked for a missing file.
 */
export function inlineLinksIn(state: EditorState, from: number, to: number): LinkHit[] {
  const hits: LinkHit[] = []
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.name !== 'Link') return undefined
      const url = childText(state, node.node, 'URL')
      if (url !== null) hits.push({ from: node.from, to: node.to, href: url })
      return false
    },
  })
  return hits
}

/** True for the gesture that follows a link in the same pane: Ctrl+click, or Cmd+click on macOS. */
export function isFollowGesture(event: MouseEvent): boolean {
  return event.button === 0 && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
}

/** True for the gesture that follows a link into an adjacent split: Ctrl+Shift+click (Cmd+Shift+click on macOS). */
export function isSplitFollowGesture(event: MouseEvent): boolean {
  return event.button === 0 && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
}

/** True for a click of the main button with no key held. */
function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
}

/** True while the keys of a follow gesture are held: Ctrl (Cmd on macOS), with or without Shift, never Alt. */
export function followKeysHeld(event: {
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
}): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey
}

/**
 * Follows the link at `pos` for a press on a widget, which CodeMirror's own handlers never see: with
 * Ctrl (Cmd) held (and optional Shift for an adjacent split), or in reading view with no key. False
 * when the press means something else.
 */
export function followPress(view: EditorView, event: MouseEvent, pos: number): boolean {
  const follow = view.state.facet(linkFollower)
  if (follow === null) return false
  const split = isSplitFollowGesture(event)
  if (!split && !isFollowGesture(event) && !(isReading(view.state) && isPlainClick(event)))
    return false
  const hit = linkAt(view.state, pos)
  if (hit === null) return false
  event.preventDefault()
  follow(split ? { ...hit, split: true } : hit)
  return true
}

/** The class the editor carries while a Ctrl+click would follow the link under the pointer. */
export const FOLLOW_CLASS = 'cm-follow-link'

/**
 * Whether the element under the pointer is text a Ctrl+click follows: a character of a line, not a
 * block widget (which answers for its own links, `blockLinkElement`), and not a link the check found
 * missing (the click then only says so).
 */
export function followableElement(target: Element | null): boolean {
  if (target === null) return false
  return target.closest('.cm-line') !== null && target.closest('.cm-md-link-broken') === null
}

/** True for a link drawn inside an HTML block (`data-href`) or a table (`data-link`), which Ctrl+click follows. */
export function blockLinkElement(target: Element | null): boolean {
  return target?.closest(`.cm-md-html-block [data-href], ${TABLE_LINK}`) != null
}

/** A link in a drawn table, unless its file is missing. */
const TABLE_LINK = '.cm-md-table [data-link]:not(.cm-md-link-broken)'

/**
 * Shows the pointer cursor over a link while Ctrl (Cmd) is held, the way the click will behave: the
 * same `linkAt` that Ctrl+click asks decides. The class is on only while all three are true: the
 * keys are held, the pointer is over the text, and a link is under it. It also follows the keys
 * when the pointer stays still, since the keyboard window events do not carry a position.
 */
function followCursor(): Extension {
  return [
    EditorView.baseTheme({
      // Reading view follows a link on a plain click, so the pointer says so with no key held.
      '&.cm-reading .cm-md-link:not(.cm-md-link-broken), &.cm-reading .cm-md-footnote, &.cm-reading .cm-md-html-block [data-href]':
        {
          cursor: 'pointer',
        },
      [`&.${FOLLOW_CLASS} .cm-content, &.${FOLLOW_CLASS} .cm-line, &.${FOLLOW_CLASS} .cm-md-html-block [data-href], &.${FOLLOW_CLASS} ${TABLE_LINK}`]:
        { cursor: 'pointer' },
    }),
    ViewPlugin.fromClass(
      class {
        readonly #view: EditorView
        #held = false
        #x = -1
        #y = -1
        #target: Element | null = null
        #on = false

        constructor(view: EditorView) {
          this.#view = view
          view.dom.addEventListener('mousemove', this.#move)
          view.dom.addEventListener('mouseleave', this.#leave)
          window.addEventListener('keydown', this.#keys)
          window.addEventListener('keyup', this.#keys)
          window.addEventListener('blur', this.#blur)
        }

        destroy(): void {
          this.#view.dom.removeEventListener('mousemove', this.#move)
          this.#view.dom.removeEventListener('mouseleave', this.#leave)
          window.removeEventListener('keydown', this.#keys)
          window.removeEventListener('keyup', this.#keys)
          window.removeEventListener('blur', this.#blur)
          this.#set(false)
        }

        readonly #move = (event: MouseEvent): void => {
          this.#held = followKeysHeld(event)
          this.#x = event.clientX
          this.#y = event.clientY
          this.#target = event.target instanceof Element ? event.target : null
          this.#refresh()
        }

        readonly #leave = (): void => {
          this.#x = -1
          this.#target = null
          this.#refresh()
        }

        readonly #keys = (event: KeyboardEvent): void => {
          this.#held = followKeysHeld(event)
          // No mouse event came with this key, so ask what is under the last known position.
          if (this.#x >= 0 && typeof document.elementFromPoint === 'function')
            this.#target = document.elementFromPoint(this.#x, this.#y)
          this.#refresh()
        }

        readonly #blur = (): void => {
          this.#held = false
          this.#refresh()
        }

        #refresh(): void {
          let on = false
          // A link in an HTML block is a link of the widget: the pointer is over it, no position to ask.
          if (this.#held && this.#x >= 0 && blockLinkElement(this.#target)) on = true
          else if (this.#held && this.#x >= 0 && followableElement(this.#target)) {
            const pos = this.#view.posAtCoords({ x: this.#x, y: this.#y })
            on = pos !== null && linkAt(this.#view.state, pos) !== null
          }
          this.#set(on)
        }

        #set(on: boolean): void {
          if (on === this.#on) return
          this.#on = on
          this.#view.dom.classList.toggle(FOLLOW_CLASS, on)
        }
      },
    ),
  ]
}

/**
 * What follows a link the editor was asked to follow, for the block widgets that show links of
 * their own (an HTML block's `<a>`): they cannot be found by position, so they call this directly.
 * Null without `linkNavigation`, and then a link is only text.
 */
export const linkFollower = Facet.define<(hit: LinkHit) => void, ((hit: LinkHit) => void) | null>({
  combine: (values) => values[0] ?? null,
})

/**
 * Follows a link on Ctrl+click: calls `follow` with the target as written and keeps the click
 * from moving the caret. A plain click is left to CodeMirror, which only places the caret. What a
 * target may do is decided by the link guard in Rust, never here. While Ctrl is held over a link
 * the cursor is a pointer, so the click is no surprise.
 */
export function linkNavigation(follow: (hit: LinkHit) => void): Extension {
  return [
    linkFollower.of(follow),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        const split = isSplitFollowGesture(event)
        if (!split && !isFollowGesture(event)) return false
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (pos === null) return false
        const hit = linkAt(view.state, pos)
        if (hit === null) return false
        event.preventDefault()
        follow(split ? { ...hit, split: true } : hit)
        return true
      },
      // Reading view follows a link on a plain click, once the press has not made a selection.
      click(event, view) {
        if (!isReading(view.state) || !isPlainClick(event)) return false
        if (!view.state.selection.main.empty) return false
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (pos === null) return false
        const hit = linkAt(view.state, pos)
        if (hit === null) return false
        event.preventDefault()
        follow(hit)
        return true
      },
    }),
    followCursor(),
  ]
}
