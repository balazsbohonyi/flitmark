/**
 * An HTML block drawn as a widget (P9.2-T24): the tree `htmlModel.ts` made, built into fresh elements
 * one by one. Nothing here reads markup: no markup string is ever parsed into the page, no attribute copied from the document except
 * the ones the model already checked (an `align` word, an image size, a link address kept as data and
 * never as an `href`). A press on the block puts the caret at its start, which shows the source; a
 * Ctrl+click on a link follows it the way a Markdown link is followed.
 */
import type { WidgetType, EditorView } from '@codemirror/view'
import { isFollowGesture, isSplitFollowGesture, linkFollower } from '../../links'
import { isReading } from '../../readingView'
import type { HtmlNode } from './htmlModel'
import { edgeClasses, tableParts, tableRows, type HtmlElementNode } from './htmlTable'
import type { HtmlBlockItem } from './scan'
import {
  BlockWidget,
  CELL_PADDING,
  fillIndent,
  LIST_GAP_EXTRA,
  pictureFrame,
  ROW_HEIGHT,
} from './widgets'

/** The height one line of text is guessed at, in px, and the height a picture is guessed at. */
const LINE_GUESS = 26
const PICTURE_GUESS = 120

/** The classes the inline layer gives each tag, so a pair drawn in a line and in a block look alike. */
const INLINE_CLASS: Readonly<Record<string, string>> = {
  a: 'cm-md-link',
  b: 'cm-md-strong',
  strong: 'cm-md-strong',
  i: 'cm-md-em',
  em: 'cm-md-em',
  cite: 'cm-md-em',
  dfn: 'cm-md-em',
  var: 'cm-md-em',
  s: 'cm-md-strike',
  strike: 'cm-md-strike',
  del: 'cm-md-strike',
  u: 'cm-md-html-u',
  ins: 'cm-md-html-u',
  code: 'cm-md-code',
  tt: 'cm-md-code',
  samp: 'cm-md-code',
  kbd: 'cm-md-html-kbd',
  mark: 'cm-md-html-mark',
  sub: 'cm-md-html-sub',
  sup: 'cm-md-html-sup',
  small: 'cm-md-html-small',
  abbr: 'cm-md-html-abbr',
  q: 'cm-md-html-q',
}

/** The element a block tag is drawn as. Text-level tags are all spans, with a class for their look. */
function elementFor(tag: string): HTMLElement {
  switch (tag) {
    case 'p':
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
    case 'figure':
    case 'figcaption':
      return document.createElement(tag)
    case 'div':
    case 'center':
      return document.createElement('div')
    case 'details':
    case 'summary':
      return document.createElement(tag)
    default:
      return document.createElement('span')
  }
}

/** The height the pictures and the tables of `nodes` are guessed at, a closed fold's left out. */
function guessHeight(nodes: readonly HtmlNode[]): number {
  let height = 0
  for (const node of nodes) {
    if (node.type === 'img') height += node.height ?? PICTURE_GUESS
    else if (node.type !== 'el') continue
    else if (node.tag === 'table') {
      for (const row of tableRows(node)) {
        // A row is as tall as its tallest cell.
        const cells = row.children.map((cell) => guessHeight([cell]) + CELL_PADDING)
        height += Math.max(ROW_HEIGHT, ...cells)
      }
    } else if (node.tag !== 'details' || node.open) height += guessHeight(node.children)
  }
  return height
}

/** The address every picture of `nodes` loads from, in order, null for a refused one. */
function pictureSources(nodes: readonly HtmlNode[]): (string | null)[] {
  const found: (string | null)[] = []
  for (const node of nodes) {
    if (node.type === 'img') found.push(node.src)
    else if (node.type === 'el') found.push(...pictureSources(node.children))
  }
  return found
}

/** An HTML block drawn from its allowed tags, as plain read-only content. */
export class HtmlBlockWidget extends BlockWidget {
  readonly kind = 'html'
  readonly nodes: readonly HtmlNode[]
  /** The block's own text, which is what makes two widgets for it the same widget. */
  readonly source: string
  /** Where each picture loads from. The text can stay the same while these change (the folder moved). */
  readonly #pictures: string

  /** The whitespace a block in a list item starts after: the item's indentation, then what is typed. */
  readonly indent: string
  /** True when a list ends with this block and other content follows directly. */
  readonly listEnd: boolean
  readonly #item: HtmlBlockItem

  constructor(item: HtmlBlockItem) {
    super()
    this.nodes = item.nodes
    this.source = item.source
    this.indent = item.shift + item.indent
    this.#item = item
    this.listEnd = item.listEnd
    this.#pictures = JSON.stringify(pictureSources(item.nodes))
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof HtmlBlockWidget &&
      other.source === this.source &&
      other.indent === this.indent &&
      JSON.stringify(other.#item.marker) === JSON.stringify(this.#item.marker) &&
      other.listEnd === this.listEnd &&
      other.#pictures === this.#pictures
    )
  }

  override get estimatedHeight(): number {
    // A closed fold shows its title line only, so its body is not counted. A table is counted by rows.
    const shown = this.source
      .replace(/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?<\/details>/gi, '<details>\n')
      .replace(/<table\b[\s\S]*<\/table\s*>/gi, '')
    const lines = shown.split('\n').length
    const gap = this.listEnd ? LIST_GAP_EXTRA : 0
    return lines * LINE_GUESS + guessHeight(this.nodes) + gap
  }

  override toDOM(view: EditorView): HTMLElement {
    const content = document.createElement('div')
    content.className = 'cm-md-html-block'
    // What the editor holds: the content itself, or for a block in a list item a row of an invisible
    // stand-in for the typed whitespace (as wide as the text it replaces) and the content.
    let shell = content
    if (this.indent !== '') {
      shell = document.createElement('div')
      shell.className = 'cm-md-table-indented'
      const gap = document.createElement('span')
      gap.className = 'cm-md-table-indent cm-md-html-gap'
      fillIndent(gap, this.#item.shift, this.#item.indent, this.#item.marker)
      shell.append(gap, content)
    }
    if (this.listEnd) shell.classList.add('cm-md-list-end')
    this.#build(content, this.nodes, view, shell)
    // A fold opening or closing changes the block's height: have it measured.
    content.addEventListener(
      'toggle',
      () => {
        view.requestMeasure()
      },
      true,
    )
    shell.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      const target = event.target instanceof Element ? event.target : null
      // A press on a fold's summary opens or closes it; the caret stays where it was.
      // The browser opens the fold on the click that follows; the press itself must not take the focus
      // from the editor (a summary is focusable), or typing after opening a fold would go nowhere.
      if (target?.closest('summary') && !target.closest('[data-href]')) {
        event.preventDefault()
        view.focus()
        return
      }
      // Where the widget is now: its DOM can outlive edits that moved the block.
      const start = view.posAtDOM(shell)
      const link = target?.closest<HTMLElement>('[data-href]')
      const follow = view.state.facet(linkFollower)
      const reading = isReading(view.state)
      const split = isSplitFollowGesture(event)
      if (
        link !== null &&
        link !== undefined &&
        follow !== null &&
        (split || isFollowGesture(event) || reading)
      ) {
        event.preventDefault()
        follow({
          from: start,
          to: start + this.source.length,
          href: link.dataset.href ?? '',
          ...(split ? { split: true } : {}),
        })
        return
      }
      event.preventDefault()
      // Reading view has no caret to put there, and a click on a block must not scroll it.
      if (reading) return
      view.dispatch({ selection: { anchor: start }, scrollIntoView: true })
      view.focus()
    })
    return shell
  }

  /** A table as a drawn Markdown table looks. One of its own scrolls sideways, not one in a cell. */
  #table(
    node: HtmlElementNode,
    view: EditorView,
    shell: HTMLElement,
    inCell: boolean,
  ): HTMLElement {
    const table = document.createElement('table')
    table.className = 'cm-md-table cm-md-html-table'
    if (node.look?.width != null) table.style.width = node.look.width
    if (node.align === 'center' || node.align === 'right') table.style.marginLeft = 'auto'
    if (node.align === 'center') table.style.marginRight = 'auto'
    if (node.title !== null) table.dataset.hint = node.title
    const edges = edgeClasses(node)
    const build = (parent: HTMLElement, nodes: readonly HtmlNode[]): void => {
      for (const part of nodes) {
        if (part.type !== 'el') continue
        const element = document.createElement(part.tag)
        if (part.align !== null) element.style.textAlign = part.align
        if (part.title !== null) element.dataset.hint = part.title
        if (element instanceof HTMLTableCellElement && part.look !== null) {
          const { width, valign, nowrap, colSpan, rowSpan } = part.look
          element.classList.add(...(edges.get(part) ?? []))
          if (width !== null) element.style.width = width
          if (valign !== null) element.style.verticalAlign = valign
          if (nowrap) element.style.whiteSpace = 'nowrap'
          if (colSpan !== 1) element.colSpan = colSpan
          if (rowSpan !== 1) element.rowSpan = rowSpan
        }
        if (part.look !== null || part.tag === 'caption')
          this.#build(element, part.children, view, shell, true)
        else build(element, part.children)
        parent.append(element)
      }
    }
    build(table, tableParts(node))
    if (inCell) return table
    const wrap = document.createElement('div')
    wrap.className = 'cm-md-table-wrap'
    wrap.append(table)
    return wrap
  }

  /** Builds `nodes` into `parent`; `cell` is true inside a cell of a table. */
  #build(
    parent: HTMLElement,
    nodes: readonly HtmlNode[],
    view: EditorView,
    shell: HTMLElement,
    cell = false,
  ): void {
    for (const node of nodes) {
      switch (node.type) {
        case 'text':
          parent.append(document.createTextNode(node.text))
          break
        case 'br':
          parent.append(document.createElement('br'))
          break
        case 'hr': {
          const rule = document.createElement('hr')
          rule.className = 'cm-md-html-hr'
          parent.append(rule)
          break
        }
        case 'img':
          parent.append(pictureFrame(node, view, shell, cell))
          break
        case 'el': {
          if (node.tag === 'table') {
            parent.append(this.#table(node, view, shell, cell))
            break
          }
          const element = elementFor(node.tag)
          const heading = /^h[1-6]$/.test(node.tag)
          if (heading) element.className = `cm-md-h cm-md-h${node.tag.slice(1)}`
          else {
            // A link whose address a Markdown link would not open is plain text, as in a paragraph.
            const look = node.tag === 'a' && node.href === null ? undefined : INLINE_CLASS[node.tag]
            if (look !== undefined) element.className = look
            else element.classList.add(`cm-md-html-${node.tag}`)
          }
          if (node.align !== null) element.style.textAlign = node.align
          // An address is data on the element, never an `href`: nothing here can be navigated by the page.
          if (node.href !== null) element.dataset.href = node.href
          if (node.title !== null) element.dataset.hint = node.title
          if (node.open && element instanceof HTMLDetailsElement) element.open = true
          this.#build(element, node.children, view, shell, cell)
          parent.append(element)
          break
        }
      }
    }
  }
}
