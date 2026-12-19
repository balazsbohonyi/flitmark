/**
 * A standalone `<svg>` drawn as a picture (P9.3-T84): one `<img>` whose address holds the SVG
 * (`svgModel.ts` says why nothing else of it may reach the page). Its box is known before it loads,
 * so the text under it does not move. A press puts the caret at its start, which shows the source.
 */
import type { EditorView, WidgetType } from '@codemirror/view'
import { isReading } from '../../readingView'
import type { SvgBlockItem } from './scan'
import type { SvgPicture } from './svgModel'
import { BlockWidget } from './widgets'

/** The padding above and below the picture, in px, as for an image on a line of its own. */
const PADDING = 14
/** The width of the text column a height is guessed for until the editor is told it, in px. */
const COLUMN_GUESS = 720

export class SvgBlockWidget extends BlockWidget {
  readonly kind = 'svg'
  readonly picture: SvgPicture
  /** The SVG's own text, which is what makes two widgets for it the same widget. */
  readonly source: string
  readonly #item: SvgBlockItem
  readonly #column: number
  /** The height guessed when the widget was made. A new guess makes a new widget. */
  readonly #guess: number

  constructor(item: SvgBlockItem, column = 0) {
    super()
    this.picture = item.picture
    this.source = item.source
    this.#item = item
    this.#column = column
    this.#guess = this.estimatedHeight
  }

  /** This picture with its height guessed anew, for a text column `column` pixels wide. */
  inColumn(column: number): SvgBlockWidget {
    return new SvgBlockWidget(this.#item, column)
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof SvgBlockWidget &&
      other.source === this.source &&
      other.#guess === this.#guess
    )
  }

  /** A new guess alone changes nothing that is drawn. */
  override updateDOM(dom: HTMLElement): boolean {
    return drawnFrom.get(dom) === this.source
  }

  override get estimatedHeight(): number {
    const { width, height, ratio, maxWidth } = this.picture.box
    if (height !== null) return height + PADDING * 2
    const room = this.#column > 0 ? this.#column : COLUMN_GUESS
    const asked = width.unit === '%' ? (room * width.value) / 100 : width.value
    return Math.min(asked, room, maxWidth ?? Infinity) / ratio + PADDING * 2
  }

  override toDOM(view: EditorView): HTMLElement {
    const { src, alt, box } = this.picture
    const shell = document.createElement('div')
    shell.className = 'cm-md-svg-block'
    const card = document.createElement('div')
    card.className = 'cm-md-svg-card'
    card.style.width = `${String(box.width.value)}${box.width.unit}`
    card.style.maxWidth = box.maxWidth === null ? '100%' : `min(100%, ${String(box.maxWidth)}px)`
    const img = document.createElement('img')
    img.alt = alt
    img.decoding = 'async'
    img.draggable = false
    if (box.height === null) img.style.aspectRatio = String(box.ratio)
    else img.style.height = `${String(box.height)}px`
    img.src = src
    card.append(img)
    shell.append(card)
    shell.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      // Reading view has no caret to put there, and a click on a block must not scroll it.
      if (isReading(view.state)) return
      // Where the widget is now: its DOM can outlive edits that moved the block.
      view.dispatch({ selection: { anchor: view.posAtDOM(shell) }, scrollIntoView: true })
      view.focus()
    })
    drawnFrom.set(shell, this.source)
    return shell
  }
}

/** The source each element was drawn from. */
const drawnFrom = new WeakMap<HTMLElement, string>()
