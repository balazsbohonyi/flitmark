/**
 * How tall each line of a document is on the preview minimap, worked out from the text alone
 * (P9.3-T91). The editor has heights too, but it only guesses those of lines that were never on
 * screen and corrects them as it scrolls, and each correction moved everything below it on the
 * minimap. These heights say the same before and after a scroll. They are close to the page's, not
 * equal to them.
 *
 * No syntax tree is asked, since a parser that is still catching up would move the minimap as well.
 * The text is read in units (a heading, a fenced block, a table, a line of text), and each unit
 * starts with nothing left over from the one before. So after an edit only the units around it are
 * read again.
 *
 * What the text cannot tell (how tall a drawn diagram, a picture or an HTML block is) is laid over
 * this by `withBlocks`.
 */
import type { ChangeSet, Text } from '@codemirror/state'
import { FRONTMATTER_MAX_LINES, frontmatterEnd } from './livePreview/frontmatter'
import { guessDiagramHeight } from './livePreview/blocks/diagramGuess'
import { FOOTNOTE_SCALE, guessMathHeight, guessTableHeight } from './livePreview/blocks/guesses'

/** A font as the page has it: its size, and how wide a letter is at a size of 1. */
export interface Face {
  readonly size: number
  readonly widthOf: (code: number) => number
}

/** What the page's styles make of a line, in its CSS pixels. */
export interface PageMetrics {
  /** Two pages with the same key have the same heights for the same text. */
  readonly key: string
  /** The room a row of text has. */
  readonly room: number
  readonly wrap: boolean
  /** The height of a row of body text. */
  readonly line: number
  readonly body: Face
  /** The width of a letter of body text, taken over many. */
  readonly letter: number
  readonly strong: Face
  /** Inline code, and the room at each of its ends. */
  readonly code: Face
  readonly codeEdge: number
  /** For each level of heading its font, the height of a row, and the room above the first. */
  readonly headings: readonly {
    readonly face: Face
    readonly row: number
    readonly above: number
  }[]
  /** The lines of a code block: the font, a row, and the room over the first and under the last line. */
  readonly block: {
    readonly face: Face
    readonly row: number
    readonly above: number
    readonly below: number
    /** The room at both sides together. */
    readonly sides: number
  }
  /** Whether formulas and diagrams are drawn. */
  readonly math: boolean
  readonly mermaid: boolean
}

/** Lines, from 1, that one thing on the page stands for, and its height there. */
export interface BlockHeight {
  readonly first: number
  readonly last: number
  readonly height: number
}

const TAB = 4
/** The lines an opening `$$` or `---` looks for its closing one in. */
const REACH = FRONTMATTER_MAX_LINES

/** A unit starts here. */
const START = 1
/** A unit starts here that looked ahead for a closing line and found none: an edit may make one. */
const OPEN = 2

const FENCE = /^([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})[ \t]*([^\s`]*)([^`]*)$/
/** The start of a footnote's definition, whose text is smaller. Its later lines count as body text. */
const FOOTNOTE = /^ {0,3}\[\^[^[\]\s]+\]:/
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/
const HEADING_END = /[ \t]+#+[ \t]*$/
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const DELIMITERS = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
const QUOTE = /^(?: {0,3}>[ \t]?)+/
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(\[[ xX]\][ \t]+)?/
const MATH_LINE = /^[ \t]*\$\$(?!\$).*\S.*\$\$[ \t]*$/
const MATH_EDGE = /^[ \t]*\$\$[ \t]*$/
/** What ends a list on the line after it, with no blank one between. */
const AFTER_LIST = /^(?:#{1,6}[ \t]|>|`{3}|~{3}|\$\$|([-*_])(?:[ \t]*\1){2,}[ \t]*$)/
/** The target of a link, from the bracket that closes its text. */
const TARGET = /\]\([^)\n]*\)/y
const TAG = /<\/?[a-zA-Z][^>\n]*>/y

const SPACE = 32
const isWord = (code: number): boolean =>
  (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)

/** A line longer than this is wrapped in part, and the rest taken to be like it. */
const LONG = 10_000

/** Counts the rows that text set letter by letter takes, breaking after a blank where it can. */
class Rows {
  count = 1
  private at: number
  /** Where the last place to break is, 0 for none in this row. */
  private gap = 0
  private readonly room: number

  constructor(room: number, start = 0) {
    this.room = room
    this.at = start
  }

  put(width: number, code: number): void {
    if (this.at + width > this.room && this.at > 0) {
      this.count++
      this.at = this.gap > 0 ? this.at - this.gap : 0
      this.gap = 0
    }
    this.at += width
    if (code === SPACE || code === 45) this.gap = this.at
  }
}

const widthIn = (face: Face, code: number): number =>
  code === 9 ? TAB * face.widthOf(SPACE) * face.size : face.widthOf(code) * face.size

/** The rows of text shown as it is written. */
function rowsOfSource(text: string, face: Face, room: number): number {
  const rows = new Rows(room)
  const read = Math.min(text.length, LONG)
  for (let at = 0; at < read; at++) {
    const code = text.charCodeAt(at)
    rows.put(widthIn(face, code), code)
  }
  return Math.ceil((rows.count * text.length) / Math.max(1, read)) || 1
}

/** The rows of text with its Markdown drawn: marks and link targets gone, code and bold in their fonts. */
function rowsOfText(
  text: string,
  from: number,
  face: Face,
  metrics: PageMetrics,
  room: number,
  start = 0,
): number {
  const rows = new Rows(room, start)
  let strong = false
  const codeFace: Face = {
    size: (metrics.code.size * face.size) / metrics.body.size,
    widthOf: metrics.code.widthOf,
  }
  for (let at = from; at < text.length; at++) {
    const code = text.charCodeAt(at)
    switch (code) {
      case 92: {
        // A backslash hides itself before a mark.
        const next = text.charCodeAt(at + 1)
        if (next > SPACE && next < 127 && !isWord(next)) {
          at++
          rows.put(widthIn(face, next), next)
          continue
        }
        break
      }
      case 96: {
        let end = at
        while (text.charCodeAt(end) === 96) end++
        const run = text.slice(at, end)
        let close = text.indexOf(run, end)
        while (close >= 0 && text.charCodeAt(close + run.length) === 96) {
          let past = close
          while (text.charCodeAt(past) === 96) past++
          close = text.indexOf(run, past)
        }
        if (close < 0) {
          at = end - 1
          continue
        }
        rows.put(metrics.codeEdge, 0)
        for (let in_ = end; in_ < close; in_++) {
          const letter = text.charCodeAt(in_)
          rows.put(widthIn(codeFace, letter), letter)
        }
        rows.put(metrics.codeEdge, 0)
        at = close + run.length - 1
        continue
      }
      case 42:
      case 95:
      case 126: {
        let end = at
        while (text.charCodeAt(end) === code) end++
        const before = at === 0 ? SPACE : text.charCodeAt(at - 1)
        const after = end >= text.length ? SPACE : text.charCodeAt(end)
        const loose = before <= SPACE && after <= SPACE
        const inWord = code === 95 && isWord(before) && isWord(after)
        if (!loose && !inWord && (code !== 126 || end - at === 2)) {
          if (code !== 126 && end - at >= 2) strong = !strong
          at = end - 1
          continue
        }
        break
      }
      case 91:
        // The bracket of a link goes when a target follows its text.
        if (text.indexOf('](', at) > 0) continue
        break
      case 93:
        TARGET.lastIndex = at
        if (TARGET.test(text)) {
          at = TARGET.lastIndex - 1
          continue
        }
        break
      case 60:
        TAG.lastIndex = at
        if (TAG.test(text)) {
          at = TAG.lastIndex - 1
          continue
        }
        break
    }
    const set = strong && face === metrics.body ? metrics.strong : face
    rows.put(widthIn(set, code), code)
  }
  return rows.count
}

/** Reads the line with a number, from 1, or undefined past the end. */
type Reader = (line: number) => string | undefined

/** What one unit wrote: the heights of its lines go to `out`; the answer is how its start is marked. */
function readUnit(read: Reader, at: number, metrics: PageMetrics, out: number[]): number {
  const text = read(at) ?? ''
  const { line, wrap } = metrics
  if (text === '') {
    out.push(line)
    return START
  }
  const room = Math.max(metrics.body.size, metrics.room)
  const spread = (lines: number, height: number): number => {
    for (let n = 0; n < lines; n++) out.push(height / lines)
    return START
  }
  /** How many lines it is from here to the one that `closes`, both counted, or 0 for none near. */
  const closing = (closes: RegExp): number => {
    for (let n = 1; n <= REACH; n++) {
      const next = read(at + n)
      if (next === undefined) return 0
      if (closes.test(next)) return n + 1
    }
    return 0
  }

  const fence = FENCE.exec(text)
  if (fence !== null) {
    const run = fence[2] ?? ''
    const closes = new RegExp(`^[ \\t>]*${run.charAt(0)}{${String(run.length)},}[ \\t]*$`)
    const inside: string[] = []
    let closed = false
    for (let n = at + 1; !closed; n++) {
      const next = read(n)
      if (next === undefined) break
      if (closes.test(next)) closed = true
      else inside.push(next)
    }
    const lines = inside.length + (closed ? 2 : 1)
    const name = (fence[3] ?? '').toLowerCase()
    if (closed && name === 'mermaid' && metrics.mermaid)
      return spread(lines, guessDiagramHeight(inside.join('\n')))
    if (closed && name === 'math' && metrics.math)
      return spread(lines, guessMathHeight(inside.length))
    const { face, row, above, below, sides } = metrics.block
    const wide = Math.max(face.size, room - sides)
    out.push(row + above)
    for (const next of inside) out.push(wrap ? rowsOfSource(next, face, wide) * row : row)
    if (closed) out.push(row)
    out[out.length - 1] = (out[out.length - 1] ?? 0) + below
    return START
  }

  if (metrics.math && text.includes('$$')) {
    if (MATH_LINE.test(text)) return spread(1, guessMathHeight(1))
    if (MATH_EDGE.test(text)) {
      const lines = closing(MATH_EDGE)
      if (lines > 0) return spread(lines, guessMathHeight(lines - 2))
      out.push(line)
      return OPEN
    }
  }

  const heading = HEADING.exec(text)
  if (heading !== null) {
    const style = metrics.headings[(heading[1]?.length ?? 1) - 1]
    if (style !== undefined) {
      const shown = text.replace(HEADING_END, '')
      const rows = wrap ? rowsOfText(shown, heading[0].length, style.face, metrics, room) : 1
      out.push(rows * style.row + style.above)
      return START
    }
  }

  if (RULE.test(text)) {
    out.push(line + 1)
    return START
  }

  const next = read(at + 1)
  if (text.includes('|') && next?.includes('-') === true && DELIMITERS.test(next)) {
    const rows = [text]
    let lines = 2
    for (let row = read(at + lines); row !== undefined && row.trim() !== '';) {
      if (HEADING.test(row) || FENCE.test(row)) break
      rows.push(row)
      lines++
      row = read(at + lines)
    }
    return spread(lines, tableHeight(rows, metrics, room))
  }

  const quote = QUOTE.exec(text)?.[0].length ?? 0
  const item = ITEM.exec(quote === 0 ? text : text.slice(quote))
  const list = item !== null || /^[ \t]/.test(text)

  if (!list && quote === 0 && next !== undefined && text.trim() !== '') {
    const under = UNDERLINE.exec(next)?.[1]
    const style = under === undefined ? undefined : metrics.headings[under.startsWith('=') ? 0 : 1]
    if (style !== undefined) {
      const rows = wrap ? rowsOfText(text, 0, style.face, metrics, room) : 1
      out.push(rows * style.row + style.above, line)
      return START
    }
  }

  const scale = FOOTNOTE.test(text) ? FOOTNOTE_SCALE : 1
  let rows = 1
  if (wrap) {
    const { body } = metrics
    const bar = quote === 0 ? 0 : 3 + 0.75 * body.size
    let start = 0
    let from = quote
    if (item !== null) {
      // The blanks before a marker are drawn twice (listLayout.ts).
      for (const letter of item[1] ?? '') start += 2 * widthIn(body, letter.charCodeAt(0))
      for (const letter of `${item[2] ?? ''} `)
        start += widthIn(metrics.strong, letter.charCodeAt(0))
      if (item[3] !== undefined) start += 1.35 * body.size
      from += item[0].length
    }
    const part = text.length > LONG ? text.slice(0, LONG) : text
    rows = rowsOfText(part, from, body, metrics, Math.max(body.size, (room - bar) / scale), start)
    rows = Math.ceil((rows * text.length) / Math.max(1, part.length))
  }
  const gap = list && next !== undefined && AFTER_LIST.test(next) ? line : 0
  out.push(rows * line * scale + gap)
  return START
}

/** `<br>` in a cell, which starts a line there. */
const BREAK = /<br(?:\s[^>]*)?\/?>/i

const cellsOf = (row: string): string[] =>
  row
    .trim()
    .replace(/^\|/, '')
    .replace(/(^|[^\\])\|$/, '$1')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())

/** A table's rows with their cells wrapped into shares of the column, as the page lays them out. */
function tableHeight(rows: readonly string[], metrics: PageMetrics, room: number): number {
  const size = 0.95 * metrics.body.size
  const face: Face = { size, widthOf: metrics.body.widthOf }
  const cells = rows.map((row) => cellsOf(row).map((cell) => cell.split(BREAK)))
  const columns = cells[0]?.length ?? 1
  const widthOf = (text: string): number => {
    let width = 0
    for (let at = 0; at < text.length; at++) width += widthIn(face, text.charCodeAt(at))
    return width
  }
  // Each cell has 0.8em at its sides and a line.
  const sides = 1.6 * size + 1
  const wanted = Array.from({ length: columns }, (_, column) =>
    cells.reduce(
      (most, row) =>
        (row[column] ?? []).reduce((longer, part) => Math.max(longer, widthOf(part)), most),
      size,
    ),
  )
  const sum = wanted.reduce((total, width) => total + width, 0)
  const share = Math.min(1, Math.max(size, room - columns * sides) / sum)
  const taken = cells.map((row) =>
    wanted.reduce(
      (most, width, column) =>
        Math.max(
          most,
          (row[column] ?? []).reduce(
            (sum, part) =>
              sum + (share === 1 ? 1 : rowsOfText(part, 0, face, metrics, width * share)),
            0,
          ),
        ),
      1,
    ),
  )
  return guessTableHeight(taken, metrics.body.size, metrics.line)
}

/** Reads units from line `at` on until `done` says the next one need not be read. */
function readUnits(
  read: Reader,
  at: number,
  lines: number,
  metrics: PageMetrics,
  done: (line: number) => boolean,
): { heights: number[]; starts: number[]; next: number } {
  const heights: number[] = []
  const starts: number[] = []
  let next = at
  while (next <= lines && !done(next)) {
    starts.push(readUnit(read, next, metrics, heights))
    next = at + heights.length
    while (starts.length < heights.length) starts.push(0)
  }
  return { heights, starts, next }
}

/** The lines of the frontmatter, when `doc` has one. */
const frontmatterLines = (doc: Text): number => {
  const end = frontmatterEnd(doc)
  return end === null ? 0 : doc.lineAt(end).number
}

export class PageHeights {
  readonly metrics: PageMetrics
  /** The height of each line. */
  private readonly heights: Float64Array
  /** Where units start: `START`, `OPEN`, or 0 for the other lines. */
  private readonly starts: Uint8Array
  /** The height above each line, and after the last one the height of them all; made when asked for. */
  private sums: Float64Array | null = null

  private constructor(metrics: PageMetrics, heights: Float64Array, starts: Uint8Array) {
    this.metrics = metrics
    this.heights = heights
    this.starts = starts
  }

  private get above(): Float64Array {
    if (this.sums !== null) return this.sums
    const { heights } = this
    const sums = new Float64Array(heights.length + 1)
    let sum = 0
    for (let at = 0; at < heights.length; at++) {
      sum += heights[at] ?? 0
      sums[at + 1] = sum
    }
    this.sums = sums
    return sums
  }

  static of(doc: Text, metrics: PageMetrics): PageHeights {
    const lines = [...doc.iterLines()]
    const front = frontmatterLines(doc)
    const found = readUnits(
      (n) => lines[n - 1],
      front + 1,
      doc.lines,
      metrics,
      () => false,
    )
    const heights = new Float64Array(doc.lines).fill(metrics.line, 0, front)
    heights.set(found.heights, front)
    const starts = new Uint8Array(doc.lines)
    if (front > 0) starts[0] = START
    starts.set(found.starts, front)
    return new PageHeights(metrics, heights, starts)
  }

  get lines(): number {
    return this.heights.length
  }

  get total(): number {
    return this.above[this.heights.length] ?? 0
  }

  /** The height above the line `line`, from 0; the number of lines gives the height of all. */
  topOf(line: number): number {
    return this.above[Math.min(this.heights.length, Math.max(0, line))] ?? 0
  }

  /** The line, from 0, that a height is in. */
  lineAt(height: number): number {
    const { above } = this
    let low = 0
    let high = this.heights.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if ((above[middle + 1] ?? 0) <= height) low = middle + 1
      else high = middle
    }
    return Math.max(0, low)
  }

  /** The height at a place counted in lines, from 0, such as 2.5 for the middle of the third. */
  heightOf(place: number): number {
    const line = Math.min(this.heights.length - 1, Math.max(0, Math.floor(place)))
    return this.topOf(line) + (place - line) * (this.heights[line] ?? 0)
  }

  /** The place at a height: `heightOf` the other way round. */
  placeOf(height: number): number {
    const line = this.lineAt(height)
    const tall = this.heights[line] ?? 0
    return line + (tall > 0 ? Math.min(1, Math.max(0, (height - this.topOf(line)) / tall)) : 0)
  }

  /**
   * The heights after an edit, and the lines of the new text that were read again for it. Units
   * before the edit may have looked ahead into it, so reading starts with the one before it, or with
   * one further up that was still looking for its end; it stops where a unit starts as one did before.
   */
  edited(
    before: Text,
    changes: ChangeSet,
    doc: Text,
  ): { heights: PageHeights; first: number; last: number } {
    let from = doc.length
    let to = 0
    let oldTo = 0
    changes.iterChangedRanges((_fromA, toA, fromB, toB) => {
      from = Math.min(from, fromB)
      to = Math.max(to, toB)
      oldTo = Math.max(oldTo, toA)
    })
    const front = frontmatterLines(doc)
    const oldFront = frontmatterLines(before)
    const grown = doc.lines - before.lines
    const changed = Math.max(doc.lineAt(to).number, before.lineAt(oldTo).number + grown)

    let first = doc.lineAt(Math.min(from, doc.length)).number
    const unit = (line: number): number => {
      let at = Math.min(line, this.starts.length)
      while (at > 1 && this.starts[at - 1] === 0) at--
      return Math.max(1, at)
    }
    first = unit(first)
    if (first > 1) first = unit(first - 1)
    for (let at = first - 1; at >= Math.max(1, first - REACH); at--) {
      if (this.starts[at - 1] === OPEN) first = at
    }
    // Where the frontmatter ends is for the whole text to say.
    if (front !== oldFront + (first <= oldFront ? grown : 0) || first <= front) first = front + 1
    const lastFront = Math.max(front, oldFront + grown)
    const found = readUnits(
      (n) => (n <= doc.lines ? doc.line(n).text : undefined),
      first,
      doc.lines,
      this.metrics,
      (n) => n > changed && n > lastFront && (this.starts[n - grown - 1] ?? 0) !== 0,
    )
    const heights = new Float64Array(doc.lines)
    const starts = new Uint8Array(doc.lines)
    heights.set(this.heights.subarray(0, first - 1))
    starts.set(this.starts.subarray(0, first - 1))
    if (first === front + 1) {
      heights.fill(this.metrics.line, 0, front)
      starts.fill(0, 0, front)
      if (front > 0) starts[0] = START
    }
    heights.set(found.heights, first - 1)
    starts.set(found.starts, first - 1)
    heights.set(this.heights.subarray(found.next - grown - 1), found.next - 1)
    starts.set(this.starts.subarray(found.next - grown - 1), found.next - 1)
    return {
      heights: new PageHeights(this.metrics, heights, starts),
      first: first === front + 1 ? 1 : first,
      last: found.next - 1,
    }
  }

  /** These heights with the given blocks as tall as they are said to be. */
  withBlocks(blocks: readonly BlockHeight[]): PageHeights {
    let heights: Float64Array | undefined
    for (const { first, last, height } of blocks) {
      let held = 0
      for (let at = first - 1; at < last; at++) held += this.heights[at] ?? 0
      if (Math.abs(held - height) < 0.01) continue
      heights ??= this.heights.slice()
      heights.fill(height / (last - first + 1), first - 1, last)
    }
    return heights === undefined ? this : new PageHeights(this.metrics, heights, this.starts)
  }
}
