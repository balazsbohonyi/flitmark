/**
 * What stands for the tags of a fold (issue #34). The title row is the native element a fold in one
 * HTML block is drawn with, so the two look the same, but its body is in the document under it: the
 * element is told whether it is open, and a press on it asks the field to open or close the fold.
 */
import { EditorView, WidgetType } from '@codemirror/view'
import { BUILT_IN_BODY_FAMILY } from '../../documentFonts'
import { HtmlBlockWidget } from '../blocks/htmlBlock'
import type { HtmlNode } from '../blocks/htmlModel'

/** The height of a title row at the default fonts, in px: a line of text and the room around it. */
const TITLE_HEIGHT = 56
const RAW_LINE = 26

/** A piece of HTML in place of its source: a title row, or text between the tags of folds. */
export class FoldHtmlWidget extends HtmlBlockWidget {
  /** Whether the fold is open, or null for a piece that is not a title. */
  readonly open: boolean | null
  readonly #toggle: ((view: EditorView, pos: number) => void) | null

  constructor(
    source: string,
    nodes: readonly HtmlNode[],
    title: { open: boolean; toggle: (view: EditorView, pos: number) => void } | null,
  ) {
    super({
      kind: 'html',
      from: 0,
      to: 0,
      nodes,
      source,
      indent: '',
      shift: '',
      marker: null,
      listEnd: false,
    })
    this.open = title?.open ?? null
    this.#toggle = title?.toggle ?? null
  }

  override eq(other: WidgetType): boolean {
    return other instanceof FoldHtmlWidget && super.eq(other) && other.open === this.open
  }

  override get estimatedHeight(): number {
    if (this.open === false) return TITLE_HEIGHT
    const raw = this.source.split('\n').length - (this.open === null ? 0 : 2)
    return (this.open === null ? 0 : TITLE_HEIGHT) + Math.max(0, raw) * RAW_LINE
  }

  override toDOM(view: EditorView): HTMLElement {
    const shell = super.toDOM(view)
    shell.classList.add('cm-md-fold')
    const fold = shell.querySelector<HTMLDetailsElement>(':scope > details')
    if (this.open === null || fold === null) return shell
    fold.open = this.open
    fold.querySelector(':scope > summary')?.addEventListener('click', (event) => {
      // The fold opens with the text under it, when the field says so.
      event.preventDefault()
      if (event.target instanceof Element && event.target.closest('[data-href]') !== null) return
      this.#toggle?.(view, view.posAtDOM(shell))
    })
    return shell
  }

  /** Opening and closing keeps the element, so a picture in the title does not load again. */
  override updateDOM(dom: HTMLElement, _view: EditorView, from: WidgetType): boolean {
    if (!(from instanceof FoldHtmlWidget) || this.open === null || from.open === null) return false
    if (!super.eq(from)) return false
    const fold = dom.querySelector<HTMLDetailsElement>(':scope > details')
    if (fold === null) return false
    fold.open = this.open
    return true
  }
}

/** Stands after the source of the opening tags for the body of a closed fold. A press opens it. */
export class FoldMoreWidget extends WidgetType {
  readonly #open: (view: EditorView, pos: number) => void

  constructor(open: (view: EditorView, pos: number) => void) {
    super()
    this.#open = open
  }

  override eq(other: WidgetType): boolean {
    return other instanceof FoldMoreWidget
  }

  override toDOM(view: EditorView): HTMLElement {
    const more = document.createElement('span')
    more.className = 'cm-md-fold-more'
    more.textContent = '…'
    more.dataset.hint = 'Show the hidden lines'
    more.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      this.#open(view, view.posAtDOM(more))
      view.focus()
    })
    return more
  }
}

/** Stands for a line that holds only a closing tag. */
export class FoldEndWidget extends WidgetType {
  override eq(): boolean {
    return true
  }

  override get estimatedHeight(): number {
    return 0
  }

  override toDOM(): HTMLElement {
    const end = document.createElement('div')
    end.className = 'cm-md-fold-end'
    return end
  }
}

export const foldTheme = EditorView.baseTheme({
  // The lines of an HTML block are in the code font. One that is drawn is body text, and so are the
  // blanks before a title in a list item.
  '.cm-content .cm-line.cm-md-fold-line': {
    fontFamily: `var(--doc-font-body, ${BUILT_IN_BODY_FAMILY})`,
    fontSize: 'var(--doc-size, 17px)',
    lineHeight: 'var(--doc-line-height, 1.6)',
  },
  '.cm-md-html-block.cm-md-fold': {
    display: 'inline-block',
    boxSizing: 'border-box',
    maxWidth: '100%',
    verticalAlign: 'top',
    textIndent: '0',
    // A line has the room on the left that a block has not.
    paddingLeft: '0',
  },
  '.cm-md-fold-more': {
    cursor: 'pointer',
    margin: '0 0.4em',
    padding: '0 0.4em',
    borderRadius: '4px',
    backgroundColor: 'var(--muted)',
    color: 'var(--muted-foreground)',
  },
})
