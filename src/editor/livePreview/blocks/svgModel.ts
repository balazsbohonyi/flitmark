/**
 * A standalone `<svg>` of a document as the address of a picture (P9.3-T84). A Markdown file is
 * untrusted text, and an SVG can hold scripts, styles for the whole page and remote files, so none of
 * its elements ever enter the page: the widget shows it through an `<img>`, where the browser runs
 * no script, loads no other file and keeps its styles and ids to itself. That isolation is the
 * protection, so nothing is cleaned here.
 *
 * The browser's inert `DOMParser` reads the text as HTML, as a web page would (an SVG copied out of
 * one has no `xmlns`), and it is written back as a file of its own. What is not one whole SVG has no
 * picture, and stays source rather than being drawn wrong.
 */

/** The longest SVG that is drawn, in characters. */
export const MAX_SVG = 200_000

/** What a browser gives an SVG that states no size. */
const DEFAULT_WIDTH = 300
const DEFAULT_HEIGHT = 150

/** The box of the picture. `null` for a side means it follows from the other one and the proportions. */
export interface SvgBox {
  /** The width in px, or a share of the text column in percent. */
  readonly width: { readonly unit: 'px' | '%'; readonly value: number }
  /** A fixed height in px, for a percent width whose height is stated; else null. */
  readonly height: number | null
  /** Width over height, when the height follows the width. */
  readonly ratio: number
  /** The most the picture may be wide, in px, when the SVG says so. */
  readonly maxWidth: number | null
}

export interface SvgPicture {
  /** A `data:` address holding the whole SVG. */
  readonly src: string
  readonly alt: string
  readonly box: SvgBox
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const OPENS = /^\s*<svg(?=[\s>/])/i
const CLOSES = /<\/svg\s*>\s*$/i
/** A name the file can be written with. HTML takes others (`@click`), a standalone SVG does not. */
const XML_NAME = /^[A-Za-z_][\w.-]*$/

/** True when `text` starts with an `<svg>` tag: the cheap check before anything else is read. */
export function opensSvg(text: string): boolean {
  return OPENS.test(text)
}

const UNITS: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  em: 16,
  rem: 16,
  ex: 8,
}

type Length = SvgBox['width']

/** A stated length, or null for none and for one that cannot be read (`auto`, `calc()`). */
function lengthOf(text: string | null): Length | null {
  const match = /^\s*\+?(\d*\.?\d+(?:e[+-]?\d+)?)\s*([a-z]*|%)\s*$/i.exec(text ?? '')
  if (match === null) return null
  const value = Number(match[1])
  const unit = (match[2] ?? '').toLowerCase()
  if (!Number.isFinite(value)) return null
  if (unit === '%') return { unit: '%', value: Math.min(100, value) }
  const scale = UNITS[unit]
  return scale === undefined ? null : { unit: 'px', value: value * scale }
}

/** The width and height of the `viewBox`, or null when it has none that can be used. */
function viewBoxOf(svg: Element): { width: number; height: number } | null {
  const parts = (svg.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const [, , width, height] = parts
  if (parts.length !== 4 || width === undefined || height === undefined) return null
  if (!parts.every(Number.isFinite) || width <= 0 || height <= 0) return null
  return { width, height }
}

/**
 * The box the SVG asks for, and the root's own size set to match, so the picture fills its box. Null
 * when it asks to be drawn as nothing (a sheet of symbols, `width="0"`).
 */
function takeBox(svg: SVGSVGElement): SvgBox | null {
  const { style } = svg
  if (style.display === 'none') return null
  const width = lengthOf(style.width) ?? lengthOf(svg.getAttribute('width'))
  const stated = lengthOf(style.height) ?? lengthOf(svg.getAttribute('height'))
  if (width?.value === 0 || stated?.value === 0) return null
  // A percent height is of a page that has none to give, so it says nothing.
  const height = stated?.unit === 'px' ? stated.value : null
  const cap = lengthOf(style.maxWidth)
  const maxWidth = cap?.unit === 'px' && cap.value > 0 ? cap.value : null
  const view = viewBoxOf(svg)
  for (const name of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'])
    style.removeProperty(name)

  if (width?.unit === '%' && (height !== null || view === null)) {
    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')
    return { width, height: height ?? DEFAULT_HEIGHT, ratio: 1, maxWidth }
  }
  const ratio = view === null ? null : view.width / view.height
  const across =
    width?.unit === 'px'
      ? width.value
      : height !== null && ratio !== null && width === null
        ? height * ratio
        : (view?.width ?? DEFAULT_WIDTH)
  const down =
    height !== null && width?.unit !== '%'
      ? height
      : ratio === null
        ? DEFAULT_HEIGHT
        : across / ratio
  // Without a viewBox a narrower picture would be cut off, not made smaller.
  if (view === null) svg.setAttribute('viewBox', `0 0 ${String(across)} ${String(down)}`)
  svg.setAttribute('width', String(across))
  svg.setAttribute('height', String(down))
  return {
    width: width?.unit === '%' ? width : { unit: 'px', value: across },
    height: null,
    ratio: across / down,
    maxWidth,
  }
}

/** Takes off the attributes HTML reads and a standalone SVG cannot be written with. */
function dropUnwritable(svg: Element): void {
  for (const element of [svg, ...svg.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      if (attribute.namespaceURI !== null || XML_NAME.test(attribute.name)) continue
      element.removeAttributeNode(attribute)
    }
  }
}

function altOf(svg: Element): string {
  const title = [...svg.children].find((child) => child.localName === 'title')?.textContent
  for (const text of [svg.getAttribute('aria-label'), title]) {
    const words = text?.replace(/\s+/g, ' ').trim() ?? ''
    if (words !== '') return words.slice(0, 300)
  }
  return 'SVG image'
}

function read(source: string): SvgPicture | null {
  if (typeof DOMParser === 'undefined' || source.length > MAX_SVG) return null
  if (!OPENS.test(source) || !CLOSES.test(source)) return null
  const { head, body } = new DOMParser().parseFromString(source, 'text/html')
  // Anything beside the SVG (text after it, a second one, HTML that broke out of it) would be lost.
  const beside = [...head.childNodes, ...body.childNodes].filter(
    (node) =>
      node !== body.firstElementChild &&
      (node.textContent ?? '').trim() + node.nodeName !== '#text',
  )
  const svg = body.firstElementChild
  if (svg === null || beside.length > 0) return null
  if (svg.localName !== 'svg' || svg.namespaceURI !== SVG_NAMESPACE) return null
  const alt = altOf(svg)
  const box = takeBox(svg as SVGSVGElement)
  if (box === null) return null
  dropUnwritable(svg)
  const file = new XMLSerializer().serializeToString(svg)
  // Read back as the file it will be: one that is not well formed would be a broken picture.
  const check = new DOMParser().parseFromString(file, 'image/svg+xml')
  if (check.querySelector('parsererror') !== null) return null
  return { src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file)}`, alt, box }
}

/** The last SVGs read, by their text: moving the caret in and out of one does not read it again. */
const pictures = new Map<string, SvgPicture | null>()
const REMEMBERED = 16

/** `source` as a picture, or null when it is not one whole SVG and stays source. */
export function readSvg(source: string): SvgPicture | null {
  const known = pictures.get(source)
  if (known !== undefined) return known
  let picture: SvgPicture | null = null
  try {
    picture = read(source)
  } catch {
    // Half a character, or a name no file can hold: it stays source.
  }
  pictures.set(source, picture)
  if (pictures.size > REMEMBERED) {
    const oldest = pictures.keys().next()
    if (oldest.done !== true) pictures.delete(oldest.value)
  }
  return picture
}

/** For tests. */
export function resetSvgs(): void {
  pictures.clear()
}
