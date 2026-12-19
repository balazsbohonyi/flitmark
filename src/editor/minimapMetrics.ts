/**
 * What the page's styles make of each kind of line, for the heights of the preview minimap
 * (P9.3-T91): read once from a few lines no one sees, dressed as the page dresses its own, and kept
 * until the styles or the fonts change. How wide letters are is asked of a canvas, letter by letter.
 */
import type { EditorView } from '@codemirror/view'
import { settings } from '@/lib/settings'
import type { Face, PageMetrics } from './minimapHeights'

/** The size letters are measured at, in px. */
const MEASURED_AT = 100
/** Letters whose widths together say whether a font is another one than before. */
const SAMPLE = 'The quick brown fox 0123'
/** The text the editor takes the width of a letter from, when no line of the page will do. */
const LETTERS = 'abc def ghi jkl mno pqr stu'
/** The width of half of a letter that takes two codes, for a size of 1. */
const HALF_PAIR = 0.65

type Side = 'paddingLeft' | 'paddingRight' | 'paddingTop' | 'paddingBottom' | 'borderLeftWidth'

type Styles = Omit<PageMetrics, 'key' | 'room' | 'wrap' | 'math' | 'mermaid'> & {
  /** What a line keeps free at its sides together. */
  readonly sides: number
  readonly key: string
}

let held: { readonly ratio: number; readonly styles: Styles } | null = null

/** Has the styles read again at the next asking: a theme, a setting or a font may have changed. */
export function forgetPageStyles(): void {
  held = null
}

/** How wide the letters of a font are, each asked for once. */
function lettersOf(
  context: CanvasRenderingContext2D,
  weight: string,
  family: string,
): Face['widthOf'] {
  const plain = new Float32Array(256).fill(-1)
  const others = new Map<number, number>()
  const font = `${weight} ${String(MEASURED_AT)}px ${family}`
  const measured = (code: number): number => {
    if (code >= 0xd800 && code <= 0xdfff) return HALF_PAIR
    if (context.font !== font) context.font = font
    return context.measureText(String.fromCharCode(code)).width / MEASURED_AT
  }
  return (code) => {
    if (code < 256) {
      let width = plain[code] ?? 0
      if (width < 0) plain[code] = width = measured(code)
      return width
    }
    let width = others.get(code)
    if (width === undefined) others.set(code, (width = measured(code)))
    return width
  }
}

/** How wide `text` is in one row. */
const widthOf = (text: string, face: Face): number =>
  [...text].reduce((sum, letter) => sum + face.widthOf(letter.charCodeAt(0)), 0) * face.size

/** Reads the styles off lines put on the page for a moment, or null where there is no layout. */
function readStyles(view: EditorView): Styles | null {
  const page = getComputedStyle(view.contentDOM)
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText =
    'position:absolute;top:0;left:0;width:600px;height:0;overflow:hidden;visibility:hidden;contain:strict'
  box.style.fontFamily = page.fontFamily
  box.style.fontSize = page.fontSize
  // As a ratio: the length it computes to would be the same for a heading as for body text.
  const ratio = Number.parseFloat(page.lineHeight) / Number.parseFloat(page.fontSize)
  box.style.lineHeight = Number.isFinite(ratio) ? String(ratio) : page.lineHeight
  const add = (classes: string): HTMLElement => {
    const line = document.createElement('div')
    line.className = `cm-line ${classes}`
    line.textContent = 'x'
    box.append(line)
    return line
  }
  const body = add('')
  const code = document.createElement('span')
  code.className = 'cm-md-code'
  const strong = document.createElement('span')
  strong.className = 'cm-md-strong'
  // On a line of their own: code makes its line a little taller.
  add('').append(code, strong)
  const headings = [1, 2, 3, 4, 5, 6].map((level) => add(`cm-md-h cm-md-h${String(level)}`))
  const first = add('cm-md-box cm-md-box-code cm-md-box-first')
  const middle = add('cm-md-box cm-md-box-code cm-md-box-mid')
  const last = add('cm-md-box cm-md-box-code cm-md-box-last')
  view.dom.append(box)
  try {
    const tall = (line: HTMLElement): number => line.getBoundingClientRect().height
    const line = tall(body)
    if (line <= 0) return null
    const context = document.createElement('canvas').getContext('2d')
    if (context === null) return null
    const faceOf = (element: HTMLElement): Face => {
      const { fontSize, fontWeight, fontFamily } = getComputedStyle(element)
      return {
        size: Number.parseFloat(fontSize),
        widthOf: lettersOf(context, fontWeight, fontFamily),
      }
    }
    const room = (element: HTMLElement, ...sides: Side[]): number => {
      const style = getComputedStyle(element)
      return sides.reduce((sum, side) => sum + (Number.parseFloat(style[side]) || 0), 0)
    }
    const row = tall(middle)
    const text = faceOf(body)
    const styles = {
      sides: room(body, 'paddingLeft', 'paddingRight'),
      line,
      body: text,
      letter: widthOf(LETTERS, text) / LETTERS.length,
      strong: faceOf(strong),
      code: faceOf(code),
      codeEdge: room(code, 'paddingLeft', 'borderLeftWidth'),
      headings: headings.map((heading) => {
        const above = room(heading, 'paddingTop', 'paddingBottom')
        return { face: faceOf(heading), row: tall(heading) - above, above }
      }),
      block: {
        face: faceOf(middle),
        row,
        above: tall(first) - row,
        below: tall(last) - row,
        sides:
          room(middle, 'paddingLeft', 'paddingRight') - room(body, 'paddingLeft', 'paddingRight'),
      },
    }
    const wide = (face: Face): number => widthOf(SAMPLE, face)
    const faces = [styles.body, styles.strong, styles.code, styles.block.face]
    return {
      ...styles,
      key: JSON.stringify([styles, ...[...faces, ...styles.headings.map((h) => h.face)].map(wide)]),
    }
  } finally {
    box.remove()
  }
}

/** The styles for a page with no layout: every row alike, as the editor guesses it. */
function plainStyles(view: EditorView): Styles {
  const line = view.defaultLineHeight
  const wide = view.defaultCharacterWidth
  const face: Face = { size: 1, widthOf: () => wide }
  return {
    sides: 0,
    line,
    body: face,
    letter: wide,
    strong: face,
    code: face,
    codeEdge: 0,
    headings: Array.from({ length: 6 }, () => ({ face, row: line, above: 0 })),
    block: { face, row: line, above: 0, below: 0, sides: 0 },
    key: JSON.stringify([line, wide]),
  }
}

/**
 * The width of a letter on the page. The editor's own comes from whichever short line it last
 * measured, so it changed during a scroll, and the minimap's width with it.
 */
export const letterWidth = (view: EditorView): number =>
  held?.styles.letter ?? view.defaultCharacterWidth

/** The metrics of the page in `view` as it is now. Reads layout: for a measure's read. */
export function pageMetrics(view: EditorView): PageMetrics {
  const ratio = window.devicePixelRatio || 1
  if (held?.ratio !== ratio) {
    const read = readStyles(view)
    held = read === null ? null : { ratio, styles: read }
  }
  const { sides, key, ...styles } = held?.styles ?? plainStyles(view)
  const width = view.contentDOM.clientWidth - sides
  const wrap = view.lineWrapping && width > 0
  const room = wrap ? width : 0
  const { math, mermaid, html } = settings.editor
  return {
    ...styles,
    room,
    wrap,
    math,
    mermaid,
    key: `${key} ${String(room)} ${String(wrap)} ${String(math)} ${String(mermaid)} ${String(html)}`,
  }
}
