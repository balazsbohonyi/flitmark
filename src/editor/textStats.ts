import type { Text } from '@codemirror/state'
import { scanHeadings } from './headingSlug'
import { frontmatterEnd } from './livePreview/frontmatter'

/**
 * Words and characters of a text, for the status bar. No word crosses a line break, so a text's
 * counts are the sum of its parts', and CodeMirror's text is a tree that keeps the parts an edit
 * does not touch (a selection cut from it too). The counts of each part are remembered, so after
 * the first time only what changed is read.
 */
export interface TextStats {
  /** Runs without white space that hold a letter or a digit. */
  readonly words: number
  /** Characters that take two units of the string, such as most emoji. */
  readonly wide: number
}

/** Full Markdown document statistics, computed lazily when the user opens the stats popover. */
export interface DocumentStats {
  readonly words: number
  readonly chars: number
  readonly charsNoSpaces: number
  /** Estimated reading time in minutes at 200 words/min (0 when empty, 1 for 1..200 words). */
  readonly readingMinutes: number
  readonly paragraphs: number
  readonly headings: number
  readonly tasks: { readonly done: number; readonly total: number }
}

/** Reading-time pace used for document statistics (words per minute). */
export const READING_WPM = 200

/** Formats reading time at 200 words/min (e.g. `0 min read`, `< 1 min read`, `4 min read`). */
export function formatReadingTime(words: number): string {
  if (words <= 0) return '0 min read'
  if (words < READING_WPM) return '< 1 min read'
  return `${String(Math.ceil(words / READING_WPM))} min read`
}

const known = new WeakMap<Text, TextStats>()

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d+[.)])(?:[ \t]+|$)/
const TASK_ITEM = /^ {0,3}(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+\[([ xX])\](?:[ \t]+|$)/

function read(text: string): TextStats {
  let words = 0
  for (const [run] of text.matchAll(/\S+/g)) if (LETTER_OR_DIGIT.test(run)) words += 1
  let wide = 0
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at)
    if (unit >= 0xd800 && unit <= 0xdbff) wide += 1
  }
  return { words, wide }
}

/**
 * The counts of `text`, or null when reading it all would pass `budget.leaves` parts that are not
 * known yet. What was read is kept, so asking again goes on from there.
 */
export function textStats(text: Text, budget: { leaves: number }): TextStats | null {
  const found = known.get(text)
  if (found !== undefined) return found
  let stats: TextStats
  if (text.children === null) {
    if (budget.leaves <= 0) return null
    budget.leaves -= 1
    stats = read(text.sliceString(0))
  } else {
    let words = 0
    let wide = 0
    for (const child of text.children) {
      const part = textStats(child, budget)
      if (part === null) return null
      words += part.words
      wide += part.wide
    }
    stats = { words, wide }
  }
  known.set(text, stats)
  return stats
}

/** Counts non-whitespace Unicode code points in a single line of text. */
function countNonSpaceCodePoints(line: string): number {
  let count = 0
  for (let at = 0; at < line.length; at++) {
    const unit = line.charCodeAt(at)
    if (unit >= 0xd800 && unit <= 0xdbff && at + 1 < line.length) {
      count += 1
      at += 1
      continue
    }
    if (!/\s/.test(line.charAt(at))) count += 1
  }
  return count
}

/**
 * Computes full statistics for a Markdown document on demand. Reuses cached leaf stats for words
 * and total characters, and walks lines once for non-space characters, paragraphs, and tasks,
 * excluding YAML frontmatter and fenced code blocks from structural counts.
 */
export function computeDocumentStats(doc: Text): DocumentStats {
  const base = textStats(doc, { leaves: Number.POSITIVE_INFINITY }) ?? { words: 0, wide: 0 }
  const words = base.words
  const chars = doc.length - base.wide
  const readingMinutes = words <= 0 ? 0 : Math.ceil(words / READING_WPM)
  const headings = scanHeadings(doc).length

  let charsNoSpaces = 0
  let paragraphs = 0
  let doneTasks = 0
  let totalTasks = 0

  const frontEnd = frontmatterEnd(doc)
  let fence: string | null = null
  let inParagraph = false
  let paragraphLines = 0
  let canSetext = false

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    const text = line.text
    charsNoSpaces += countNonSpaceCodePoints(text)

    if (frontEnd !== null && line.from < frontEnd) continue

    const fenceMatch = FENCE.exec(text)
    if (fence !== null) {
      if (
        fenceMatch?.[1] !== undefined &&
        fenceMatch[1].startsWith(fence.charAt(0)) &&
        fenceMatch[1].length >= fence.length
      ) {
        fence = null
      }
      continue
    }
    if (fenceMatch?.[1] !== undefined) {
      fence = fenceMatch[1]
      inParagraph = false
      paragraphLines = 0
      canSetext = false
      continue
    }

    const taskMatch = TASK_ITEM.exec(text)
    if (taskMatch !== null) {
      totalTasks += 1
      if (taskMatch[1]?.toLowerCase() === 'x') doneTasks += 1
      inParagraph = false
      paragraphLines = 0
      canSetext = false
      continue
    }

    const trimmed = text.trim()
    if (trimmed === '') {
      inParagraph = false
      paragraphLines = 0
      canSetext = false
      continue
    }

    if (canSetext && SETEXT_UNDERLINE.test(text)) {
      // The previous line was a Setext heading, not a prose paragraph.
      if (inParagraph && paragraphLines === 1) paragraphs = Math.max(0, paragraphs - 1)
      inParagraph = false
      paragraphLines = 0
      canSetext = false
      continue
    }

    const unquoted = text.replace(/^(?: {0,3}>[ \t]?)+/, '')
    if (
      unquoted.trim() === '' ||
      ATX_HEADING.test(unquoted) ||
      THEMATIC_BREAK.test(unquoted) ||
      LIST_ITEM.test(unquoted)
    ) {
      inParagraph = false
      paragraphLines = 0
      canSetext = false
      continue
    }

    if (!inParagraph) {
      paragraphs += 1
      inParagraph = true
      paragraphLines = 1
    } else {
      paragraphLines += 1
    }
    canSetext = !/^(?: {4}|\t| {0,3}[>*+-]| {0,3}\d+[.)])/.test(text)
  }

  return {
    words,
    chars,
    charsNoSpaces,
    readingMinutes,
    paragraphs,
    headings,
    tasks: { done: doneTasks, total: totalTasks },
  }
}
