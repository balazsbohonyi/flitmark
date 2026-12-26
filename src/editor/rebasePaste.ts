/**
 * Rebase relative Markdown links and images on cross-folder paste (issue #80).
 *
 * Pure CodeMirror 6 / TypeScript module (zero Vue imports). Tracks the source document path of the
 * most recent internal copy/cut and rewrites relative targets in `[text](...)`, `![alt](...)`,
 * `[ref]: ...`, `<img src="...">`, and `<a href="...">` when pasted into a saved Markdown document
 * in a different folder. Preserves `#fragments`, `:line`/`#L` suffixes, link titles, angle/percent
 * conventions, and line endings; leaves web URLs, same-file `#anchors`, code blocks, and inline
 * code untouched.
 */
import { Facet } from '@codemirror/state'
import { splitColonLine } from '@/lib/lineSuffix'
import { relativeLinkPath, resolveRelativePath, sameFolder } from '@/lib/relPath'

export interface PasteRebaseContext {
  /** Absolute path of the destination document, or `''` if untitled. */
  readonly path: () => string
  /** Optional subtle feedback called only when at least one link was rebased. */
  readonly onRebased?: (count: number) => void
}

export const pasteRebaseContext = Facet.define<PasteRebaseContext, PasteRebaseContext | null>({
  combine: (values) => values[0] ?? null,
})

interface RecordedCopy {
  readonly path: string
  readonly normalizedText: string
}

let lastCopy: RecordedCopy | null = null

const normalizeEol = (text: string): string => text.replace(/\r\n?/g, '\n')

/** Remembers the source document path alongside text copied or cut inside Flitmark. */
export function recordInternalCopy(sourcePath: string, text: string): void {
  if (sourcePath === '' || text === '') return
  lastCopy = { path: sourcePath, normalizedText: normalizeEol(text) }
}

/** Returns the recorded source path if `pastedText` matches the last internal copy/cut, else `null`. */
export function sourcePathForPaste(pastedText: string): string | null {
  if (lastCopy === null || pastedText === '') return null
  return normalizeEol(pastedText) === lastCopy.normalizedText ? lastCopy.path : null
}

/** Clears recorded copy metadata. For tests. */
export function resetInternalCopy(): void {
  lastCopy = null
}

export interface RebaseResult {
  readonly text: string
  readonly count: number
}

interface TextEdit {
  readonly from: number
  readonly to: number
  readonly insert: string
}

type Wrapping = 'bare' | 'angle' | 'double' | 'single'

function isSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r'
}

function safeDecode(text: string): string | null {
  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

function unescapeMarkdown(raw: string): string {
  return raw.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1')
}

function encodeLinkPath(
  newPath: string,
  wrapping: Wrapping,
  hadPercent: boolean,
  hasColonLine: boolean,
): string {
  const angle = wrapping === 'angle' && !hadPercent
  let out = ''
  for (const ch of newPath) {
    const code = ch.codePointAt(0) ?? 0
    const isAsciiAlphaNum =
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a)
    const plain = isAsciiAlphaNum || '-._~/!$+,;@'.includes(ch)
    const rawHere =
      !hadPercent &&
      (code > 0x7f || (angle && (ch === ' ' || ch === '(' || ch === ')'))) &&
      code >= 0x20
    if (plain || rawHere) {
      out += ch
    } else {
      const bytes = new TextEncoder().encode(ch)
      for (const byte of bytes) {
        out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
      }
    }
  }
  if (hasColonLine && !out.includes('.') && !out.includes('/')) {
    out = `./${out}`
  }
  return out
}

function rebaseTarget(
  text: string,
  from: number,
  to: number,
  wrapping: Wrapping,
  markdown: boolean,
  fromFile: string,
  toFile: string,
): TextEdit | null {
  const whole = text.slice(from, to)
  const hashIdx = whole.indexOf('#')
  const beforeHash = hashIdx >= 0 ? whole.slice(0, hashIdx) : whole
  if (beforeHash === '') return null // Same-file `#anchor` stays untouched.

  const colon = splitColonLine(beforeHash)
  const rawPath = colon !== null ? colon.path : beforeHash
  if (
    rawPath === '' ||
    rawPath.startsWith('/') ||
    rawPath.startsWith('\\') ||
    /^[a-z][a-z0-9+.-]*:/i.test(rawPath)
  ) {
    return null
  }
  const unescaped = markdown ? unescapeMarkdown(rawPath) : rawPath
  const decoded = safeDecode(unescaped)
  if (decoded === null || decoded.includes(':')) return null

  const absTarget = resolveRelativePath(fromFile, decoded)
  if (absTarget === null) return null
  const nextRel = relativeLinkPath(toFile, absTarget)
  if (nextRel === null) return null

  const hadPercent = /%[0-9a-fA-F]{2}/.test(rawPath)
  const rendered = encodeLinkPath(nextRel, wrapping, hadPercent, colon !== null)
  if (rendered === rawPath) return null

  return {
    from,
    to: from + rawPath.length,
    insert: rendered,
  }
}

function afterPrefix(line: string): number {
  let i = 0
  const skip = (pos: number): number => {
    let p = pos
    while (p < line.length && (line[p] === ' ' || line[p] === '\t' || line[p] === '>')) p++
    return p
  }
  i = skip(i)
  const ul = /^[-*+][ \t]/.exec(line.slice(i))
  if (ul !== null) return skip(i + 1)
  const ol = /^\d{1,9}[.)][ \t]/.exec(line.slice(i))
  if (ol !== null) return skip(i + ol[0].length - 1)
  return i
}

function opensFence(line: string): { readonly ch: string; readonly len: number } | null {
  const i = afterPrefix(line)
  const ch = line[i]
  if (ch !== '`' && ch !== '~') return null
  let len = 0
  while (line[i + len] === ch) len++
  if (len < 3) return null
  if (ch === '`' && line.slice(i + len).includes('`')) return null
  return { ch, len }
}

function closesFence(line: string, fence: { readonly ch: string; readonly len: number }): boolean {
  let i = 0
  while (i < line.length && (line[i] === ' ' || line[i] === '\t' || line[i] === '>')) i++
  let len = 0
  while (line[i + len] === fence.ch) len++
  return len >= fence.len && line.slice(i + len).trim() === ''
}

function isIndentedCode(line: string): boolean {
  return /^(?: {4}|\t)/.test(line) && line.trim() !== ''
}

function parseDestination(
  text: string,
  start: number,
  end: number,
  inline: boolean,
): {
  readonly from: number
  readonly to: number
  readonly wrapping: Wrapping
  readonly next: number
} | null {
  let i = start
  if (i >= end) return null
  if (text[i] === '<') {
    i += 1
    const innerStart = i
    while (i < end && text[i] !== '>' && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '\\' && i + 1 < end) i += 2
      else i += 1
    }
    if (text[i] !== '>') return null
    return { from: innerStart, to: i, wrapping: 'angle', next: i + 1 }
  }
  const bareStart = i
  let parens = 0
  while (i < end && !isSpace(text[i])) {
    if (text[i] === '\\' && i + 1 < end) {
      i += 2
      continue
    }
    if (inline) {
      if (text[i] === '(') parens += 1
      else if (text[i] === ')') {
        if (parens === 0) break
        parens -= 1
      }
    }
    i += 1
  }
  if (i === bareStart) return null
  return { from: bareStart, to: i, wrapping: 'bare', next: i }
}

function scanReferenceDef(
  text: string,
  lineStart: number,
  lineEnd: number,
  fromFile: string,
  toFile: string,
  edits: TextEdit[],
): boolean {
  const line = text.slice(lineStart, lineEnd)
  const match = /^ {0,3}\[([^\]\n]+)\]:[ \t]*/.exec(line)
  if (match === null) return false
  const label = match[1] ?? ''
  if (label.startsWith('^') && !/\s/.test(label)) return false // Footnote definition
  const destStart = lineStart + match[0].length
  const dest = parseDestination(text, destStart, lineEnd, false)
  if (dest === null) return false
  const edit = rebaseTarget(text, dest.from, dest.to, dest.wrapping, true, fromFile, toFile)
  if (edit !== null) edits.push(edit)
  return true
}

function scanHtmlTag(
  text: string,
  start: number,
  end: number,
  fromFile: string,
  toFile: string,
  edits: TextEdit[],
): number {
  let j = start + 1
  while (j < end && /[a-zA-Z]/.test(text[j] ?? '')) j++
  const tagName = text.slice(start + 1, j).toLowerCase()
  const wantedAttr = tagName === 'img' ? 'src' : tagName === 'a' ? 'href' : null
  if (wantedAttr === null || (j < end && !isSpace(text[j]) && text[j] !== '/' && text[j] !== '>')) {
    return start + 1
  }
  while (j < end) {
    while (j < end && isSpace(text[j])) j++
    if (j >= end) return start + 1
    if (text[j] === '>') return j + 1
    if (text[j] === '/') {
      j++
      continue
    }
    const nameStart = j
    while (j < end && !isSpace(text[j]) && !`"'><=/`.includes(text[j] ?? '')) j++
    if (j === nameStart) return start + 1
    const attrName = text.slice(nameStart, j).toLowerCase()
    while (j < end && isSpace(text[j])) j++
    if (text[j] !== '=') continue
    j++
    while (j < end && isSpace(text[j])) j++
    let valFrom: number
    let valTo: number
    let wrapping: Wrapping = 'bare'
    if (text[j] === '"' || text[j] === "'") {
      const quote = text[j] ?? '"'
      wrapping = quote === '"' ? 'double' : 'single'
      j++
      valFrom = j
      const close = text.indexOf(quote, j)
      if (close < 0 || close >= end) return start + 1
      valTo = close
      j = close + 1
    } else {
      valFrom = j
      while (j < end && !isSpace(text[j]) && !`"'=<>`.includes(text[j] ?? '')) j++
      valTo = j
      if (valTo > valFrom && text[valTo - 1] === '/' && text[j] === '>') valTo--
    }
    if (attrName === wantedAttr) {
      const edit = rebaseTarget(text, valFrom, valTo, wrapping, false, fromFile, toFile)
      if (edit !== null) edits.push(edit)
    }
  }
  return start + 1
}

function scanInlineSpan(
  text: string,
  start: number,
  end: number,
  fromFile: string,
  toFile: string,
  edits: TextEdit[],
): void {
  let i = start
  const openers: number[] = []
  while (i < end) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < end) {
      i += 2
      continue
    }
    if (ch === '`') {
      let ticks = 0
      while (i + ticks < end && text[i + ticks] === '`') ticks++
      let k = i + ticks
      let closed = false
      while (k < end) {
        if (text[k] === '`') {
          let run = 0
          while (k + run < end && text[k + run] === '`') run++
          if (run === ticks) {
            i = k + run
            closed = true
            break
          }
          k += run
        } else {
          k++
        }
      }
      if (!closed) i += ticks
      continue
    }
    if (ch === '<') {
      i = scanHtmlTag(text, i, end, fromFile, toFile, edits)
      continue
    }
    if (ch === '[') {
      openers.push(i)
      i++
      continue
    }
    if (ch === ']') {
      const open = openers.pop()
      if (open !== undefined && text[i + 1] === '(') {
        let p = i + 2
        while (p < end && isSpace(text[p])) p++
        const dest = parseDestination(text, p, end, true)
        if (dest !== null) {
          // Verify matching closing `)` (allowing optional title).
          let after = dest.next
          while (after < end && isSpace(text[after])) after++
          let valid = false
          if (text[after] === ')') {
            valid = true
            after++
          } else if (
            dest.next < after &&
            (text[after] === '"' || text[after] === "'" || text[after] === '(')
          ) {
            const closeChar = text[after] === '(' ? ')' : text[after]
            after++
            while (after < end && text[after] !== closeChar) {
              if (text[after] === '\\' && after + 1 < end) after += 2
              else after++
            }
            if (text[after] === closeChar) {
              after++
              while (after < end && isSpace(text[after])) after++
              if (text[after] === ')') {
                valid = true
                after++
              }
            }
          }
          if (valid) {
            const edit = rebaseTarget(
              text,
              dest.from,
              dest.to,
              dest.wrapping,
              true,
              fromFile,
              toFile,
            )
            if (edit !== null) edits.push(edit)
            i = after
            continue
          }
        }
      }
    }
    i++
  }
}

/**
 * Rebases every relative link/image/reference/HTML target in `text` from `fromFile`'s folder to
 * `toFile`'s folder. Returns `{ text, count }` where `count` is the number of targets changed.
 */
export function rebaseMarkdownLinks(text: string, fromFile: string, toFile: string): RebaseResult {
  if (text === '' || fromFile === '' || toFile === '' || sameFolder(fromFile, toFile)) {
    return { text, count: 0 }
  }
  const edits: TextEdit[] = []
  let fence: { readonly ch: string; readonly len: number } | null = null
  let prevBlank = true
  let offset = 0
  const lines = text.match(/[^\r\n]*(?:\r\n|\r|\n)?/g) ?? []

  for (const line of lines) {
    if (line === '') break
    const start = offset
    const end = offset + line.length
    offset = end
    const body = line.replace(/\r?\n$|\r$/, '')

    if (fence !== null) {
      if (closesFence(body, fence)) fence = null
      prevBlank = false
      continue
    }
    const opened = opensFence(body)
    if (opened !== null) {
      fence = opened
      prevBlank = false
      continue
    }
    if (body.trim() === '') {
      prevBlank = true
      continue
    }
    if (prevBlank && isIndentedCode(body)) {
      continue
    }
    prevBlank = false
    if (scanReferenceDef(text, start, start + body.length, fromFile, toFile, edits)) {
      continue
    }
    scanInlineSpan(text, start, start + body.length, fromFile, toFile, edits)
  }

  if (edits.length === 0) return { text, count: 0 }
  edits.sort((a, b) => a.from - b.from)
  let out = ''
  let at = 0
  for (const edit of edits) {
    if (edit.from < at) continue
    out += text.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  out += text.slice(at)
  return { text: out, count: edits.length }
}
