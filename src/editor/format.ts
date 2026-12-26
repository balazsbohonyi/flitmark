import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state'

/**
 * Formatting commands as pure functions from a state to the change they make, or null when they
 * do nothing. Each toggles: a second run on the same text takes the formatting off again. They
 * read the syntax tree to know what is already formatted, so `**` inside code is not bold.
 */

/** A node of the syntax tree, typed without a direct `@lezer/common` dependency (as in scan.ts). */
type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

export interface InlineFormat {
  /** The marker written on both sides when the format is added. */
  readonly marker: string
  /** The node the parser makes for this format. */
  readonly node: 'StrongEmphasis' | 'Emphasis' | 'Strikethrough' | 'InlineCode'
  /** The node of its markers. */
  readonly mark: 'EmphasisMark' | 'StrikethroughMark' | 'CodeMark'
}

export const BOLD: InlineFormat = { marker: '**', node: 'StrongEmphasis', mark: 'EmphasisMark' }
export const ITALIC: InlineFormat = { marker: '*', node: 'Emphasis', mark: 'EmphasisMark' }
export const STRIKETHROUGH: InlineFormat = {
  marker: '~~',
  node: 'Strikethrough',
  mark: 'StrikethroughMark',
}
export const INLINE_CODE: InlineFormat = { marker: '`', node: 'InlineCode', mark: 'CodeMark' }

/** The tree, parsed at least as far as `to` when that is quick. */
function treeTo(state: EditorState, to: number) {
  return ensureSyntaxTree(state, to, 50) ?? syntaxTree(state)
}

/**
 * The innermost node of this format around `from` to `to`. A selection counts with its edges on
 * the node's edges (`**word**` selected whole); a caret only strictly inside, so a caret just after
 * a bold word starts a new pair instead of taking the bold off what was just typed.
 */
function enclosing(
  state: EditorState,
  format: InlineFormat,
  from: number,
  to: number,
): SyntaxNode | null {
  const caret = from === to
  for (
    let node: SyntaxNode | null = treeTo(state, to).resolveInner(from, 1);
    node;
    node = node.parent
  ) {
    const around = caret ? node.from < from && node.to > to : node.from <= from && node.to >= to
    if (node.name === format.node && around) return node
    if (node.name === 'Paragraph' || node.name === 'Document') break
  }
  return null
}

/** The changes that take a node's own markers away. */
function unwrap(node: SyntaxNode, format: InlineFormat): ChangeSpec[] {
  const marks: { from: number; to: number }[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === format.mark) marks.push({ from: child.from, to: child.to })
  }
  const first = marks[0]
  const last = marks.at(-1)
  if (first === undefined || last === undefined || first === last) return []
  return [
    { from: first.from, to: first.to },
    { from: last.from, to: last.to },
  ]
}

/**
 * The word touching `pos` with any leading or trailing emphasis underscores stripped so a caret
 * right outside `__word__` or `_word_` does not wrap the markers (ISC-1688).
 */
function wordAtCaret(
  state: EditorState,
  pos: number,
): { readonly from: number; readonly to: number } | null {
  const word = state.wordAt(pos)
  if (word === null) return null
  const tree = treeTo(state, word.to)
  let { from, to } = word
  while (from < to && tree.resolveInner(from, 1).name === 'EmphasisMark') from++
  while (to > from && tree.resolveInner(to, -1).name === 'EmphasisMark') to--
  if (from >= to || pos < from || pos > to) return null
  return { from, to }
}

/**
 * Toggles an inline format on the selection or word at the caret. With text selected: off when the
 * selection is that format's text or sits inside it, on otherwise, and the same text stays
 * selected. With only a caret: off when strictly inside the format, wraps the word touching the
 * caret when there is one, otherwise inserts an empty pair with the caret between.
 */
export function toggleInline(state: EditorState, format: InlineFormat): TransactionSpec | null {
  if (state.readOnly) return null
  const m = format.marker
  const spec = state.changeByRange((range) => {
    const node = enclosing(state, format, range.from, range.to)
    if (node !== null) {
      const changes = unwrap(node, format)
      if (changes.length > 0) {
        const set = state.changes(changes)
        return {
          changes: set,
          range: EditorSelection.range(set.mapPos(range.anchor, 1), set.mapPos(range.head, 1)),
        }
      }
    }
    if (range.empty) {
      const word = wordAtCaret(state, range.head)
      if (word !== null) {
        return {
          changes: [
            { from: word.from, insert: m },
            { from: word.to, insert: m },
          ],
          range: EditorSelection.cursor(range.head + m.length),
        }
      }
      return {
        changes: { from: range.from, insert: m + m },
        range: EditorSelection.cursor(range.from + m.length),
      }
    }
    return {
      changes: [
        { from: range.from, insert: m },
        { from: range.to, insert: m },
      ],
      range: EditorSelection.range(range.anchor + m.length, range.head + m.length),
    }
  })
  return { ...spec, scrollIntoView: true, userEvent: 'input.format' }
}

/** True for text that looks like a web address, so pasting it as a link target makes sense. */
export function looksLikeUrl(text: string): boolean {
  return /^(https?:\/\/|mailto:)[^\s<>]+$/i.test(text.trim())
}

/**
 * Inserts a link. Selected text becomes the link text, with the caret in the empty target;
 * a selected web address becomes the target, with the caret in the empty text; with nothing
 * selected, an empty link with the caret in its text.
 */
export function insertLink(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null
  const spec = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to)
    if (range.empty) {
      return {
        changes: { from: range.from, insert: '[]()' },
        range: EditorSelection.cursor(range.from + 1),
      }
    }
    if (looksLikeUrl(text)) {
      return {
        changes: { from: range.from, to: range.to, insert: `[](${text.trim()})` },
        range: EditorSelection.cursor(range.from + 1),
      }
    }
    const insert = `[${text}]()`
    return {
      changes: { from: range.from, to: range.to, insert },
      range: EditorSelection.cursor(range.from + insert.length - 1),
    }
  })
  return { ...spec, scrollIntoView: true, userEvent: 'input.format' }
}

const ATX = /^( {0,3})(#{1,6})(?:[ \t]+|$)/

/** True when `line` sits inside a fenced or indented code block. */
function inCode(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos)
  const firstNonSpace = line.from + (line.text.length - line.text.trimStart().length)
  const tree = treeTo(state, line.to)
  for (const at of firstNonSpace === pos ? [pos] : [pos, firstNonSpace]) {
    for (let node: SyntaxNode | null = tree.resolveInner(at, 1); node; node = node.parent) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') return true
    }
  }
  return false
}

/**
 * Raises (toward H1) or lowers (toward a paragraph) the heading of every line the selection
 * touches. Raising a paragraph makes it H6, then H5 up to H1, where it stops; lowering goes from H1
 * to H6 and then back to a paragraph. Lines in code blocks are left alone.
 */
export function shiftHeading(
  state: EditorState,
  direction: 'raise' | 'lower',
): TransactionSpec | null {
  if (state.readOnly) return null
  const changes: ChangeSpec[] = []
  const seen = new Set<number>()
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) continue
      seen.add(n)
      const line = state.doc.line(n)
      if (inCode(state, line.from)) continue
      const match = ATX.exec(line.text)
      const indent = match?.[1] ?? ''
      const level = match?.[2]?.length ?? 0
      const prefixEnd = line.from + (match?.[0].length ?? 0)
      if (level === 0) {
        if (direction === 'raise' && line.text.trim() !== '')
          changes.push({ from: line.from, insert: '###### ' })
        continue
      }
      const next = direction === 'raise' ? Math.max(1, level - 1) : level + 1
      if (next === level) continue
      const insert = next > 6 ? '' : `${indent}${'#'.repeat(next)} `
      changes.push({ from: line.from, to: prefixEnd, insert })
    }
  }
  if (changes.length === 0) return null
  return { changes, scrollIntoView: true, userEvent: 'input.format' }
}

/**
 * Raises or lowers the ATX heading at the caret together with every descendant heading in its
 * section (down to the next heading of equal or higher level, skipping code blocks) (ISC-1721).
 * Atomic boundary: if any heading in the subtree would move past H1 or H6, returns null so the
 * section hierarchy is never flattened.
 */
export function shiftSection(
  state: EditorState,
  direction: 'raise' | 'lower',
): TransactionSpec | null {
  if (state.readOnly || state.selection.ranges.length !== 1) return null
  const startLine = state.doc.lineAt(state.selection.main.head).number
  if (inCode(state, state.doc.line(startLine).from)) return null
  const rootMatch = ATX.exec(state.doc.line(startLine).text)
  if (rootMatch?.[2] === undefined) return null
  const rootLevel = rootMatch[2].length

  const headings: {
    readonly from: number
    readonly prefixEnd: number
    readonly indent: string
    readonly level: number
  }[] = [
    {
      from: state.doc.line(startLine).from,
      prefixEnd: state.doc.line(startLine).from + rootMatch[0].length,
      indent: rootMatch[1] ?? '',
      level: rootLevel,
    },
  ]

  for (let n = startLine + 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    if (inCode(state, line.from)) continue
    const match = ATX.exec(line.text)
    if (match?.[2] === undefined) continue
    const level = match[2].length
    if (level <= rootLevel) break
    headings.push({
      from: line.from,
      prefixEnd: line.from + match[0].length,
      indent: match[1] ?? '',
      level,
    })
  }

  if (direction === 'raise' && headings.some((h) => h.level <= 1)) return null
  if (direction === 'lower' && headings.some((h) => h.level >= 6)) return null

  const delta = direction === 'raise' ? -1 : 1
  const changes: ChangeSpec[] = headings.map((h) => ({
    from: h.from,
    to: h.prefixEnd,
    insert: `${h.indent}${'#'.repeat(h.level + delta)} `,
  }))
  return formatTransaction(state, changes)
}

const QUOTE_INDENT = /^((?:[ \t]*>[ \t]?)*)([ \t]*)/
const TASK_PREFIX = /^((?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(\](?:[ \t]|$))/
const TASK_FULL = /^((?:[-*+]|\d{1,9}[.)])[ \t]+\[[ xX]\](?:[ \t]+|$))/
const PLAIN_LIST = /^((?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$))/
const BULLET_PREFIX = /^([-*+])(?:[ \t]+|$)/
const NUMBER_PREFIX = /^(\d{1,9}[.)])(?:[ \t]+|$)/
const QUOTE_OPEN = /^([ \t]*>[ \t]?)/

/** The lines touched by `state`'s selection, excluding a trailing untouched line at column 0. */
function selectedLines(state: EditorState): number[] {
  const seen = new Set<number>()
  const numbers: number[] = []
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const lastLine = state.doc.lineAt(range.to)
    const last =
      range.to > range.from && range.to === lastLine.from ? lastLine.number - 1 : lastLine.number
    for (let n = first; n <= last; n++) {
      if (seen.has(n)) continue
      seen.add(n)
      numbers.push(n)
    }
  }
  return numbers
}

/** Filters selected lines to those outside code blocks, skipping blank lines in multi-line spans. */
function targetLines(state: EditorState): number[] {
  const all = selectedLines(state)
  const single = all.length === 1
  return all.filter((n) => {
    const line = state.doc.line(n)
    if (inCode(state, line.from)) return false
    return single || line.text.trim() !== ''
  })
}

/** Builds a format transaction and maps the caret forward past inserted prefixes. */
function formatTransaction(state: EditorState, changes: ChangeSpec[]): TransactionSpec | null {
  if (changes.length === 0) return null
  const set = state.changes(changes)
  const selection = EditorSelection.create(
    state.selection.ranges.map((range) =>
      EditorSelection.range(set.mapPos(range.anchor, 1), set.mapPos(range.head, 1)),
    ),
    state.selection.mainIndex,
  )
  return { changes: set, selection, scrollIntoView: true, userEvent: 'input.format' }
}

/**
 * Toggles task checkboxes across touched lines (ISC-1705):
 * - `- [ ]` <-> `- [x]` as a 1-byte edit,
 * - plain bullet or numbered list items get `[ ] `,
 * - plain lines get `- [ ] `.
 */
export function toggleTask(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null
  const changes: ChangeSpec[] = []
  for (const n of targetLines(state)) {
    const line = state.doc.line(n)
    const lead = QUOTE_INDENT.exec(line.text)
    const prefixLen = (lead?.[0] ?? '').length
    const rest = line.text.slice(prefixLen)
    const task = TASK_PREFIX.exec(rest)
    if (task?.[1] !== undefined && task[2] !== undefined) {
      const boxAt = line.from + prefixLen + task[1].length
      changes.push({ from: boxAt, to: boxAt + 1, insert: task[2] === ' ' ? 'x' : ' ' })
      continue
    }
    const list = PLAIN_LIST.exec(rest)
    if (list?.[1] !== undefined) {
      const hasSpace = /[ \t]$/.test(list[1])
      changes.push({
        from: line.from + prefixLen + list[1].length,
        insert: hasSpace ? '[ ] ' : ' [ ] ',
      })
      continue
    }
    changes.push({ from: line.from + prefixLen, insert: '- [ ] ' })
  }
  return formatTransaction(state, changes)
}

/** Toggles `- ` bullet list markers across touched lines (ISC-1706). */
export function toggleBulletList(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null
  const lines = targetLines(state)
  if (lines.length === 0) return null
  const parsed = lines.map((n) => {
    const line = state.doc.line(n)
    const prefixLen = (QUOTE_INDENT.exec(line.text)?.[0] ?? '').length
    const rest = line.text.slice(prefixLen)
    const isTask = TASK_FULL.exec(rest)
    const bullet = isTask === null ? BULLET_PREFIX.exec(rest) : null
    const numbered = isTask === null && bullet === null ? NUMBER_PREFIX.exec(rest) : null
    return { line, prefixLen, isTask, bullet, numbered }
  })
  const allBullets = parsed.every((item) => item.bullet !== null)
  const changes: ChangeSpec[] = []
  for (const { line, prefixLen, isTask, bullet, numbered } of parsed) {
    const at = line.from + prefixLen
    if (allBullets && bullet !== null) {
      changes.push({ from: at, to: at + bullet[0].length, insert: '' })
    } else if (isTask !== null) {
      changes.push({ from: at, to: at + isTask[0].length, insert: '- ' })
    } else if (numbered !== null) {
      changes.push({ from: at, to: at + numbered[0].length, insert: '- ' })
    } else if (bullet === null) {
      changes.push({ from: at, insert: '- ' })
    }
  }
  return formatTransaction(state, changes)
}

/** Toggles sequential `1. `, `2. `, ... numbered list markers across touched lines (ISC-1706). */
export function toggleNumberedList(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null
  const lines = targetLines(state)
  if (lines.length === 0) return null
  const parsed = lines.map((n) => {
    const line = state.doc.line(n)
    const prefixLen = (QUOTE_INDENT.exec(line.text)?.[0] ?? '').length
    const rest = line.text.slice(prefixLen)
    const isTask = TASK_FULL.exec(rest)
    const bullet = isTask === null ? BULLET_PREFIX.exec(rest) : null
    const numbered = isTask === null && bullet === null ? NUMBER_PREFIX.exec(rest) : null
    return { line, prefixLen, isTask, bullet, numbered }
  })
  const allNumbered = parsed.every((item) => item.numbered !== null)
  const changes: ChangeSpec[] = []
  let index = 1
  for (const { line, prefixLen, isTask, bullet, numbered } of parsed) {
    const at = line.from + prefixLen
    if (allNumbered && numbered !== null) {
      changes.push({ from: at, to: at + numbered[0].length, insert: '' })
      continue
    }
    const marker = `${String(index)}. `
    index++
    if (isTask !== null) {
      changes.push({ from: at, to: at + isTask[0].length, insert: marker })
    } else if (bullet !== null) {
      changes.push({ from: at, to: at + bullet[0].length, insert: marker })
    } else if (numbered !== null) {
      if (numbered[0] !== marker) {
        changes.push({ from: at, to: at + numbered[0].length, insert: marker })
      }
    } else {
      changes.push({ from: at, insert: marker })
    }
  }
  return formatTransaction(state, changes)
}

/** Toggles `> ` blockquote prefixes across touched lines (ISC-1706). */
export function toggleBlockquote(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null
  const lines = targetLines(state)
  if (lines.length === 0) return null
  const parsed = lines.map((n) => {
    const line = state.doc.line(n)
    const quote = QUOTE_OPEN.exec(line.text)
    return { line, quote }
  })
  const allQuoted = parsed.every((item) => item.quote !== null)
  const changes: ChangeSpec[] = []
  for (const { line, quote } of parsed) {
    if (allQuoted && quote !== null) {
      changes.push({ from: line.from, to: line.from + quote[0].length, insert: '' })
    } else {
      changes.push({ from: line.from, insert: '> ' })
    }
  }
  return formatTransaction(state, changes)
}
