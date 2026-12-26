/**
 * An HTML block of a document as a small tree of plain data (P9.2-T24): only what the allowlist in
 * `htmlAllowlist.ts` lists, with the rest stripped as GitHub strips it. A Markdown file is untrusted
 * text, so nothing of the HTML itself ever reaches the page: the browser's inert `DOMParser` reads
 * the text (it runs nothing and loads nothing), this walk copies the listed tags and the listed
 * attributes into fresh data, and the widget builds new elements from that data one by one. No markup
 * string is ever set as the content of an element, and `style`, `class`, `id`, `target` and every `on*` handler
 * are never copied.
 *
 * A block that cannot be drawn faithfully is left as source rather than drawn wrong: one whose tags
 * do not balance within it (its other half is past a blank line, which ends an HTML block), one with
 * a part of a table and no table around it, one with a list, a quote or a code block in it (not drawn
 * in this version), one too deep or too large, and one with nothing left to see after the stripping.
 */
import {
  alignOf,
  BLOCK_TAGS,
  DROPPED_WITH_CONTENT,
  INLINE_TAGS,
  isAllowedAttribute,
  isLinkTarget,
  TABLE_PARTS,
  VOID_TAGS,
  type Align,
} from '../../htmlAllowlist'
import { pixels } from './imageTag'

/** A picture in a block. `src` is what the webview may load, or null when the address is refused. */
export interface HtmlPicture {
  readonly type: 'img'
  readonly alt: string
  readonly title: string | null
  readonly src: string | null
  readonly width: number | null
  readonly height: number | null
  /** The address as written, for the failure hint. */
  readonly address: string
}

/** What the attributes of a table or one of its cells say, besides `align`. */
export interface TableLook {
  /** A CSS width, in pixels or percent. */
  readonly width: string | null
  readonly valign: string | null
  readonly nowrap: boolean
  readonly colSpan: number
  /** Zero is every row left in the cell's part of the table, as in HTML. */
  readonly rowSpan: number
}

export type HtmlNode =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'br' }
  | { readonly type: 'hr' }
  | HtmlPicture
  | {
      readonly type: 'el'
      /** A tag from the allowlist, lower case. */
      readonly tag: string
      readonly align: Align | null
      /** A link's address when a Markdown link would open it; null for any other and for non-links. */
      readonly href: string | null
      readonly title: string | null
      /** `<details open>`. */
      readonly open: boolean
      /** For a table and its cells, else null. */
      readonly look: TableLook | null
      readonly children: readonly HtmlNode[]
    }

/** Tags of structures this version does not draw: a block holding one stays source. */
const NOT_DRAWN: ReadonlySet<string> = new Set([
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'dl',
  'dt',
  'dd',
  'form',
])

/** The parts of a table that hold other parts: whitespace between those is not content. */
const HOLDS_PARTS: ReadonlySet<string> = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr'])

/** The tags whose `align` is read (an `img`'s `align` is a float in a browser, not text alignment). */
const ALIGNED: ReadonlySet<string> = new Set([
  'center',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'table',
  ...TABLE_PARTS,
])

const MAX_DEPTH = 24
const MAX_NODES = 1500
/** The most rows or columns one cell covers. */
const MAX_SPAN = 100
/** The widest a table or a cell asks for, in pixels. */
const MAX_WIDTH = 4000
/** The longest block the walk reads, in characters. */
export const MAX_HTML_BLOCK = 20000

class NotDrawn extends Error {}

/**
 * True when every opening tag of a listed paired tag has its closing tag inside `source`, and no
 * closing tag lacks an opening one. Comments are left out and void and self-closing tags need no
 * partner. An HTML block ends at a blank line, so a `<div>` whose `</div>` comes after one fails
 * this, and stays source, until the document puts them in one block. So does the middle of a table cut
 * up by blank lines: its rows balance, but the table they belong to is in another block.
 */
export function isBalanced(source: string): boolean {
  const text = source.replace(/<!--[\s\S]*?-->/g, '')
  const stack: string[] = []
  for (const match of text.matchAll(
    /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g,
  )) {
    const name = (match[2] ?? '').toLowerCase()
    const tail = match[3] ?? ''
    if (VOID_TAGS.has(name) || tail.trimEnd().endsWith('/')) continue
    if (!BLOCK_TAGS.has(name) && !INLINE_TAGS.has(name)) continue
    if (match[1] !== '/') {
      if (TABLE_PARTS.has(name) && !stack.includes('table')) return false
      stack.push(name)
      continue
    }
    const at = stack.lastIndexOf(name)
    if (at < 0) return false
    stack.length = at
  }
  return stack.length === 0
}

function attribute(element: Element, name: string): string | null {
  return element.getAttribute(name)
}

/** A `width` as CSS: whole pixels up to `MAX_WIDTH`, or a percentage up to 100. */
function widthOf(value: string | null): string | null {
  const percent = /^(\d{1,3})%$/.exec(value?.trim() ?? '')
  const size = percent === null ? pixels(value ?? undefined) : Number(percent[1])
  if (size === null || size < 1 || size > (percent === null ? MAX_WIDTH : 100)) return null
  return `${String(size)}${percent === null ? 'px' : '%'}`
}

/** A `colspan` or `rowspan`, from `least` to `MAX_SPAN`; 1 when it is not a number. */
function spanOf(value: string | null, least: 0 | 1): number {
  const text = value?.trim() ?? ''
  return /^\d+$/.test(text) ? Math.min(MAX_SPAN, Math.max(least, Number(text))) : 1
}

/** The look of a table or a cell; `valign` is looked up in its row and its part of the table too. */
function lookOf(element: Element, name: string): TableLook | null {
  if (name !== 'table' && name !== 'td' && name !== 'th') return null
  const cell = name !== 'table'
  const row = element.parentElement
  const valign = cell
    ? (attribute(element, 'valign') ??
      (row === null ? null : attribute(row, 'valign')) ??
      (row?.parentElement == null ? null : attribute(row.parentElement, 'valign')))
    : null
  const word = valign?.trim().toLowerCase() ?? ''
  return {
    width: widthOf(attribute(element, 'width')),
    valign: ['top', 'middle', 'bottom', 'baseline'].includes(word) ? word : null,
    nowrap: cell && element.hasAttribute('nowrap'),
    colSpan: cell ? spanOf(attribute(element, 'colspan'), 1) : 1,
    rowSpan: cell ? spanOf(attribute(element, 'rowspan'), 0) : 1,
  }
}

/**
 * `around` is the alignment the elements around `parent` ask for. A table and its cells carry it
 * themselves: the page centers a table by its margins, and gives a cell an alignment of its own.
 */
function walk(
  parent: Node,
  depth: number,
  budget: { nodes: number },
  resolve: (address: string) => string | null,
  around: Align | null = null,
): HtmlNode[] {
  if (depth > MAX_DEPTH) throw new NotDrawn()
  const out: HtmlNode[] = []
  const parts = HOLDS_PARTS.has(parent.nodeName.toLowerCase())
  for (const child of Array.from(parent.childNodes)) {
    if (parts && child.nodeType === 3 && (child.textContent ?? '').trim() === '') continue
    budget.nodes += 1
    if (budget.nodes > MAX_NODES) throw new NotDrawn()
    if (child.nodeType === 3) {
      const text = child.textContent ?? ''
      if (text !== '') out.push({ type: 'text', text })
      continue
    }
    if (child.nodeType !== 1) continue
    const element = child as Element
    const name = element.localName.toLowerCase()
    if (DROPPED_WITH_CONTENT.has(name)) continue
    if (NOT_DRAWN.has(name)) throw new NotDrawn()
    if (name === 'br' || name === 'hr') {
      out.push({ type: name })
      continue
    }
    if (name === 'wbr' || name === 'source') continue
    if (name === 'img') {
      const address = (attribute(element, 'src') ?? '').trim()
      if (address === '' || !isAllowedAttribute('img', 'src')) continue
      const title = attribute(element, 'title')
      out.push({
        type: 'img',
        alt: attribute(element, 'alt') ?? '',
        title: title === null || title === '' ? null : title,
        src: resolve(address),
        width: pixels(attribute(element, 'width') ?? undefined),
        height: pixels(attribute(element, 'height') ?? undefined),
        address,
      })
      continue
    }
    if (!BLOCK_TAGS.has(name) && !INLINE_TAGS.has(name)) {
      // Not listed: the tag goes and its text stays (the way GitHub strips it). A <picture> is drawn
      // as a wrapper: only the <img> inside it is, so no <source> can pick another address.
      out.push(...walk(element, depth + 1, budget, resolve, around))
      continue
    }
    const href = name === 'a' ? (attribute(element, 'href') ?? '').trim() : ''
    const title = isAllowedAttribute(name, 'title') ? attribute(element, 'title') : null
    const own =
      name === 'center'
        ? 'center'
        : ALIGNED.has(name)
          ? alignOf(attribute(element, 'align') ?? undefined)
          : null
    // A table's own `align` places the table and says nothing about the text in its cells.
    const within = name === 'table' ? around : (own ?? around)
    const look = lookOf(element, name)
    out.push({
      type: 'el',
      tag: name,
      align: look === null ? own : (own ?? around),
      href: name === 'a' && isLinkTarget(href) ? href : null,
      title: title === null || title === '' ? null : title,
      open: name === 'details' && element.hasAttribute('open'),
      look,
      children: walk(element, depth + 1, budget, resolve, within),
    })
  }
  return out
}

/** True when `nodes` hold anything a reader can see: text, a picture, a rule or a break. */
function hasContent(nodes: readonly HtmlNode[]): boolean {
  return nodes.some((node) => {
    if (node.type === 'text') return node.text.trim() !== ''
    if (node.type === 'el') return hasContent(node.children)
    return true
  })
}

/**
 * `source` as a tree of what is drawn, or null when the block stays source. `resolve` turns an image
 * address as written into what the webview may load, or null when the address is refused.
 */
export function buildHtmlModel(
  source: string,
  resolve: (address: string) => string | null,
): HtmlNode[] | null {
  if (typeof DOMParser === 'undefined' || source.length > MAX_HTML_BLOCK) return null
  if (!isBalanced(source)) return null
  try {
    const document = new DOMParser().parseFromString(source, 'text/html')
    const nodes = walk(document.body, 0, { nodes: 0 }, resolve)
    return hasContent(nodes) ? nodes : null
  } catch (error) {
    if (error instanceof NotDrawn) return null
    throw error
  }
}
