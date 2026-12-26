/**
 * The keys, values and comments of an open frontmatter (issue #49), read from the text.
 *
 * Not with the YAML parser of code blocks: it is loaded when a block first asks for it, so the colors
 * would arrive late, and it leaves keys and plain values uncolored. This reads only as much YAML as
 * the colors need, and never says that something is wrong.
 */
import type { Text } from '@codemirror/state'

/** What each kind is colored with: the theme's colors of code. A key has the color of a tag name. */
export const YAML_TOKENS = {
  key: 'syntax-keyword',
  string: 'syntax-string',
  number: 'syntax-number',
  comment: 'syntax-comment',
  punctuation: 'syntax-punctuation',
} as const
export type YamlKind = keyof typeof YAML_TOKENS
export const YAML_KINDS = Object.keys(YAML_TOKENS) as YamlKind[]

export interface YamlSpan {
  readonly from: number
  readonly to: number
  readonly kind: YamlKind
}

/** What is past this many letters keeps the plain look, so typing never waits for a hostile file. */
export const YAML_MAX = 20_000

const NUMBER =
  /^(?:[-+]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?|0x[\da-f]+|\d{4}-\d\d?-\d\d?(?:[t ][\d:.]+ ?(?:z|[-+][\d:]+)?)?)$/i
const CONSTANT = /^(?:true|false|null|~)$/i
/** The start of a text block: `|` or `>` with its marks, alone but for a comment. */
const BLOCK = /[|>][-+\d]*(?=\s*$|\s+#)/y
/** An anchor, an alias or a tag. */
const MARK = /[&*!][^\s,[\]{}]*/y
const BLANK = /^\s?$/

/** The letter at `at` is a blank, or the line ends there. */
const blankAt = (text: string, at: number): boolean => BLANK.test(text.charAt(at))
const inFlow = (letter: string): boolean => letter !== '' && ',[]{}'.includes(letter)

function skipBlanks(text: string, from: number): number {
  let at = from
  while (at < text.length && blankAt(text, at)) at++
  return at
}

function matchAt(pattern: RegExp, text: string, at: number): number | null {
  pattern.lastIndex = at
  return pattern.test(text) ? pattern.lastIndex : null
}

/** Where a quoted text ends, past its closing quote, or null when that is not on this line. */
function quoteEnd(text: string, from: number, quote: string): number | null {
  for (let at = from; at < text.length; at++) {
    const letter = text.charAt(at)
    if (quote === '"' && letter === '\\') at++
    else if (letter === quote) {
      if (quote === '"' || text.charAt(at + 1) !== "'") return at + 1
      at++
    }
  }
  return null
}

/** True when the `:` at `at` stands after a key. */
const endsKey = (text: string, at: number, flow: boolean): boolean =>
  text.charAt(at) === ':' && (blankAt(text, at + 1) || (flow && inFlow(text.charAt(at + 1))))

/** Where a text with no quotes ends: before a comment, a key's colon, or a mark of `[…]` and `{…}`. */
function plainEnd(text: string, from: number, keys: boolean, flow: boolean): number {
  let end = from + 1
  for (let at = from; at < text.length; at++) {
    const letter = text.charAt(at)
    if (BLANK.test(letter)) continue
    if (at > from) {
      if (keys && endsKey(text, at, flow)) break
      if (letter === '#' && blankAt(text, at - 1)) break
      if (flow && inFlow(letter)) break
    }
    end = at + 1
  }
  return end
}

const valueKind = (value: string): YamlKind =>
  NUMBER.test(value) || CONSTANT.test(value) ? 'number' : 'string'

function read(doc: Text, end: number): YamlSpan[] {
  const spans: YamlSpan[] = []
  /** The quote of a text that is still open where a line starts. */
  let quote: string | null = null
  /** How many `[` and `{` are open. */
  let flow = 0
  /** Lines further in than this belong to a text block (`key: |`). */
  let block: number | null = null
  // The fences keep the plain look.
  const last = doc.lineAt(end).number
  for (let n = 2; n < last; n++) {
    const line = doc.line(n)
    if (line.to > YAML_MAX) break
    const text = line.text
    const add = (from: number, to: number, kind: YamlKind): void => {
      spans.push({ from: line.from + from, to: line.from + to, kind })
    }
    let at = skipBlanks(text, 0)
    if (at === text.length) continue
    if (block !== null && at > block) {
      add(at, text.length, 'string')
      continue
    }
    block = null
    /** Where the entry this line is at starts, for a text block under it. */
    let column = at
    /** True until the key of the line has been read: what follows it is its value, colons and all. */
    let keys = true
    while ((at = skipBlanks(text, at)) < text.length) {
      const letter = text.charAt(at)
      if (letter === '#' && quote === null && blankAt(text, at - 1)) {
        add(at, text.length, 'comment')
        break
      }
      if (quote === null && keys && flow === 0 && '-?'.includes(letter) && blankAt(text, at + 1)) {
        column = at
        add(at, ++at, 'punctuation')
        continue
      }
      if ('[{'.includes(letter) && quote === null) {
        flow++
        add(at, ++at, 'punctuation')
        continue
      }
      if (flow > 0 && quote === null && inFlow(letter)) {
        if (letter !== ',') flow--
        add(at, ++at, 'punctuation')
        continue
      }
      const mark = quote === null ? matchAt(MARK, text, at) : null
      if (mark !== null) {
        add(at, mark, 'punctuation')
        at = mark
        continue
      }
      const header = quote === null && flow === 0 ? matchAt(BLOCK, text, at) : null
      if (header !== null) {
        block = column
        add(at, header, 'punctuation')
        at = header
        continue
      }

      // A text: a key when a colon follows it, else a value.
      const start = at
      const quoted = quote !== null || letter === '"' || letter === "'"
      if (quoted) {
        const open: string = quote ?? letter
        const stop = quoteEnd(text, quote === null ? at + 1 : at, open)
        quote = stop === null ? open : null
        at = stop ?? text.length
      } else at = plainEnd(text, at, keys || flow > 0, flow > 0)
      const colon = skipBlanks(text, at)
      // After a quoted key in `{…}` the colon needs no blank behind it, as in JSON.
      const isKey =
        (keys || flow > 0) &&
        (endsKey(text, colon, flow > 0) || (quoted && flow > 0 && text.charAt(colon) === ':'))
      if (isKey) {
        if (flow === 0) {
          column = start
          keys = false
        }
        add(start, at, 'key')
        add(colon, colon + 1, 'punctuation')
        at = colon + 1
      } else add(start, at, quoted ? 'string' : valueKind(text.slice(start, at)))
    }
  }
  return spans
}

/** The last answer per text: the page and the minimap ask for the same one. */
const kept = new WeakMap<Text, readonly YamlSpan[]>()

/** The stretches to color in the frontmatter that ends at `end`, in order. The fences are not in it. */
export function yamlSpans(doc: Text, end: number): readonly YamlSpan[] {
  let spans = kept.get(doc)
  if (spans === undefined) {
    spans = read(doc, end)
    kept.set(doc, spans)
  }
  return spans
}
