/**
 * Ephemeral view-only folding for Markdown heading sections (ATX and Setext) and fenced code
 * blocks (issue #74).
 *
 * Fold state lives in a `StateField` outside `previewSlot`, so folds work in Live Preview,
 * Reading view and Source view, persist across view toggles in the same tab, and never touch the
 * document bytes. When no folds are closed, updates do no whole-document scan, keeping opening and
 * typing latency unchanged on 1 MB files.
 */
import { syntaxTree } from '@codemirror/language'
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { frontmatterEnd } from './livePreview/frontmatter'
import { icon } from './livePreview/codeCopy'
import { mermaidEnabled } from './mermaid'
import { blockField } from './livePreview/blocks/field'

export type SectionFoldKind = 'heading' | 'code'

/** A heading section or fenced code block that can be folded. */
export interface FoldableRegion {
  readonly kind: SectionFoldKind
  /** 1-based line number of the heading or opening fence. */
  readonly headerLine: number
  /** Start of the header line. */
  readonly headerFrom: number
  /** End of the header line (the underline line for a Setext heading). */
  readonly headerTo: number
  /** Start of the hidden range (always `headerTo`). */
  readonly from: number
  /** End of the hidden range (last folded line's `.to`). */
  readonly to: number
  /** Heading level 1–6, or undefined for fenced code blocks. */
  readonly level?: number
}

/** A closed section or code-block fold, in the shape minimap and sticky headings consume. */
export interface ClosedSectionFold {
  readonly kind: SectionFoldKind
  /** Start of the header line. */
  readonly at: number
  /** Start of the hidden range (end of the header line). */
  readonly from: number
  /** End of the hidden range. */
  readonly to: number
  /** How many lines are collapsed beneath the header. */
  readonly hiddenLines: number
}

interface ClosedEntry {
  readonly kind: SectionFoldKind
  readonly headerFrom: number
  readonly from: number
  readonly to: number
  readonly hiddenLines: number
}

interface SectionFoldState {
  readonly entries: readonly ClosedEntry[]
  readonly closed: readonly ClosedSectionFold[]
  readonly decorations: DecorationSet
}

const EMPTY_STATE: SectionFoldState = {
  entries: [],
  closed: [],
  decorations: Decoration.none,
}

type FoldCommandEffect =
  | { readonly kind: 'set'; readonly headerFrom: number; readonly open: boolean }
  | { readonly kind: 'replace'; readonly entries: readonly ClosedEntry[] }

const foldEffect = StateEffect.define<FoldCommandEffect>()

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+.*?)?(?:[ \t]+#+)?[ \t]*$/
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const BLOCK_START = /^( {4}|\t| {0,3}[>*+-]| {0,3}\d+[.)])/

/** True when `line` closes an open fence of character `ch` and at least `len` repeats. */
function isFenceClose(text: string, ch: string, len: number): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text)
  return match?.[1] !== undefined && match[1].startsWith(ch) && match[1].length >= len
}

/** True when a Mermaid fence is drawn as a rendered diagram widget in this state. */
function isRenderedMermaid(state: EditorState, info: string): boolean {
  if (state.field(blockField, false) === undefined || !mermaidEnabled(state)) return false
  const word = /\S+/.exec(info)?.[0]?.toLowerCase() ?? ''
  return word === 'mermaid'
}

/** Trims trailing blank lines from a section end line while staying past `headerEndLine`. */
function trimTrailingBlankLines(doc: Text, headerEndLine: number, endLine: number): number {
  let last = endLine
  while (last > headerEndLine && doc.line(last).text.trim() === '') last--
  return last
}

/**
 * Scans every foldable heading section and fenced code block in `doc`.
 * Matches `scanHeadings` frontmatter, ATX, Setext, and fence rules exactly.
 */
export function scanFoldables(state: EditorState): FoldableRegion[] {
  const { doc } = state
  const frontEnd = frontmatterEnd(doc)
  const headings: {
    level: number
    headerLine: number
    headerFrom: number
    headerTo: number
    headerEndLine: number
  }[] = []
  const regions: FoldableRegion[] = []

  let fence: {
    ch: string
    len: number
    line: number
    from: number
    to: number
    skip: boolean
  } | null = null
  let previous: { from: number; line: number } | null = null

  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    if (frontEnd !== null && line.from < frontEnd) continue
    const text = line.text

    if (fence !== null) {
      if (isFenceClose(text, fence.ch, fence.len)) {
        if (!fence.skip && n > fence.line) {
          regions.push({
            kind: 'code',
            headerLine: fence.line,
            headerFrom: fence.from,
            headerTo: fence.to,
            from: fence.to,
            to: line.to,
          })
        }
        fence = null
      }
      continue
    }

    const fenceMatch = FENCE_OPEN.exec(text)
    if (fenceMatch?.[1] !== undefined) {
      const marker = fenceMatch[1]
      const info = fenceMatch[2] ?? ''
      // CommonMark: backtick info strings cannot contain backticks.
      if (!(marker.startsWith('`') && info.includes('`'))) {
        fence = {
          ch: marker.charAt(0),
          len: marker.length,
          line: n,
          from: line.from,
          to: line.to,
          skip: isRenderedMermaid(state, info),
        }
        previous = null
        continue
      }
    }

    const atx = ATX.exec(text)
    if (atx !== null) {
      headings.push({
        level: (atx[1] ?? '#').length,
        headerLine: n,
        headerFrom: line.from,
        headerTo: line.to,
        headerEndLine: n,
      })
      previous = null
      continue
    }

    const bar = previous === null ? null : SETEXT.exec(text)
    if (previous !== null && bar !== null) {
      headings.push({
        level: bar[1]?.startsWith('=') === true ? 1 : 2,
        headerLine: previous.line,
        headerFrom: previous.from,
        headerTo: line.to,
        headerEndLine: n,
      })
      previous = null
      continue
    }

    previous = text.trim() === '' || BLOCK_START.test(text) ? null : { from: line.from, line: n }
  }

  // An unclosed fence runs to the end of the document.
  if (fence !== null && !fence.skip && doc.lines > fence.line) {
    regions.push({
      kind: 'code',
      headerLine: fence.line,
      headerFrom: fence.from,
      headerTo: fence.to,
      from: fence.to,
      to: doc.line(doc.lines).to,
    })
  }

  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i]
    if (heading === undefined) continue
    let nextBoundary = doc.lines
    for (let j = i + 1; j < headings.length; j++) {
      const other = headings[j]
      if (other !== undefined && other.level <= heading.level) {
        nextBoundary = other.headerLine - 1
        break
      }
    }
    const endLine = trimTrailingBlankLines(doc, heading.headerEndLine, nextBoundary)
    if (endLine <= heading.headerEndLine) continue
    const end = doc.line(endLine)
    regions.push({
      kind: 'heading',
      headerLine: heading.headerLine,
      headerFrom: heading.headerFrom,
      headerTo: heading.headerTo,
      from: heading.headerTo,
      to: end.to,
      level: heading.level,
    })
  }

  regions.sort((a, b) => a.headerFrom - b.headerFrom)
  return regions
}

/**
 * Fast check for whether a visible line starts a foldable heading or fenced code block.
 * Uses the already-parsed syntax tree for the viewport and scans locally downward only as far
 * as needed to confirm body lines exist, so scrolling and typing stay O(visible lines).
 */
function visibleFoldableAtLine(state: EditorState, lineNumber: number): boolean {
  const { doc } = state
  if (lineNumber < 1 || lineNumber > doc.lines) return false
  const line = doc.line(lineNumber)
  const frontEnd = frontmatterEnd(doc)
  if (frontEnd !== null && line.from < frontEnd) return false

  const tree = syntaxTree(state)
  const inFencedCode = (pos: number): boolean => {
    for (
      let n: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
      n;
      n = n.parent
    ) {
      if (n.name === 'FencedCode') return true
    }
    return false
  }

  const text = line.text
  const fenceMatch = FENCE_OPEN.exec(text)
  if (fenceMatch?.[1] !== undefined) {
    const marker = fenceMatch[1]
    const info = fenceMatch[2] ?? ''
    if (marker.startsWith('`') && info.includes('`')) return false
    if (isRenderedMermaid(state, info)) return false
    // Ensure this is an opening fence (not a closing fence inside an earlier block).
    const firstNonSpace = line.from + (text.length - text.trimStart().length)
    const resolved = tree.resolveInner(firstNonSpace, 1)
    let fenced: typeof resolved | null = resolved
    while (fenced !== null && fenced.name !== 'FencedCode') fenced = fenced.parent
    if (fenced !== null && doc.lineAt(fenced.from).number !== lineNumber) return false
    return lineNumber < doc.lines
  }

  // Heading candidate: skip if inside a fenced code block.
  if (inFencedCode(line.from)) return false

  const atx = ATX.exec(text)
  if (atx !== null) {
    const level = (atx[1] ?? '#').length
    return hasSectionBody(doc, lineNumber, level)
  }

  // Setext heading: non-empty paragraph line followed by `===` or `---`.
  if (
    text.trim() !== '' &&
    !BLOCK_START.test(text) &&
    lineNumber < doc.lines &&
    SETEXT.test(doc.line(lineNumber + 1).text)
  ) {
    const bar = SETEXT.exec(doc.line(lineNumber + 1).text)
    const level = bar?.[1]?.startsWith('=') === true ? 1 : 2
    return hasSectionBody(doc, lineNumber + 1, level)
  }

  return false
}

/** True when at least one non-blank line exists after `headerEndLine` before the next heading <= `level`. */
function hasSectionBody(doc: Text, headerEndLine: number, level: number): boolean {
  for (let n = headerEndLine + 1; n <= doc.lines; n++) {
    const text = doc.line(n).text
    const fm = FENCE_OPEN.exec(text)
    if (fm?.[1] !== undefined && !(fm[1].startsWith('`') && (fm[2] ?? '').includes('`'))) {
      return true
    }
    const atx = ATX.exec(text)
    if (atx !== null) {
      return (atx[1] ?? '#').length > level
    }
    if (text.trim() !== '') {
      if (!BLOCK_START.test(text) && n < doc.lines && SETEXT.test(doc.line(n + 1).text)) {
        const nextLevel = SETEXT.exec(doc.line(n + 1).text)?.[1]?.startsWith('=') === true ? 1 : 2
        if (nextLevel <= level) return false
      }
      return true
    }
  }
  return false
}

/** Finds the foldable region starting at `lineNumber`, or null. */
export function foldableAtLine(state: EditorState, lineNumber: number): FoldableRegion | null {
  return scanFoldables(state).find((region) => region.headerLine === lineNumber) ?? null
}

/** Finds the innermost foldable region containing `pos`, or null. */
export function foldableContaining(
  state: EditorState,
  pos: number,
  excludeHeaders?: ReadonlySet<number>,
): FoldableRegion | null {
  const lineNum = state.doc.lineAt(pos).number
  const regions = scanFoldables(state)
  let best: FoldableRegion | null = null
  for (const region of regions) {
    if (excludeHeaders?.has(region.headerFrom) === true) continue
    const onHeader = lineNum === region.headerLine
    const inside = pos >= region.headerFrom && pos <= region.to
    if (!onHeader && !inside) continue
    // Prefer the innermost region (largest headerFrom; on tie, smallest span).
    if (
      best === null ||
      region.headerFrom > best.headerFrom ||
      (region.headerFrom === best.headerFrom && region.to < best.to)
    ) {
      best = region
    }
  }
  return best
}

function toEntry(doc: Text, region: FoldableRegion): ClosedEntry {
  const hiddenLines = doc.lineAt(region.to).number - doc.lineAt(region.from).number
  return {
    kind: region.kind,
    headerFrom: region.headerFrom,
    from: region.from,
    to: region.to,
    hiddenLines: Math.max(1, hiddenLines),
  }
}

const chevronDownIcon = (): SVGElement => icon([{ d: 'm6 9 6 6 6-6' }])
const chevronRightIcon = (): SVGElement => icon([{ d: 'm9 18 6-6-6-6' }])
const ellipsisIcon = (): SVGElement =>
  icon([
    { tag: 'circle', cx: '12', cy: '12', r: '1' },
    { tag: 'circle', cx: '19', cy: '12', r: '1' },
    { tag: 'circle', cx: '5', cy: '12', r: '1' },
  ])

/** Clickable pill rendered at the end of a folded heading or opening code fence. */
class SectionFoldPillWidget extends WidgetType {
  readonly headerFrom: number
  readonly hiddenLines: number
  readonly kind: SectionFoldKind

  constructor(headerFrom: number, hiddenLines: number, kind: SectionFoldKind) {
    super()
    this.headerFrom = headerFrom
    this.hiddenLines = hiddenLines
    this.kind = kind
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof SectionFoldPillWidget &&
      other.headerFrom === this.headerFrom &&
      other.hiddenLines === this.hiddenLines &&
      other.kind === this.kind
    )
  }

  override toDOM(view: EditorView): HTMLElement {
    const pill = document.createElement('span')
    pill.className = 'cm-md-fold-pill'
    pill.setAttribute('role', 'button')
    const label = `${String(this.hiddenLines)} folded ${this.hiddenLines === 1 ? 'line' : 'lines'}`
    pill.setAttribute('aria-label', `Unfold (${label})`)
    pill.dataset.hint = `Unfold (${label})`
    pill.dataset.foldPill = this.kind
    pill.append(ellipsisIcon())
    pill.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
    pill.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const spec = sectionFoldAtPos(view.state, this.headerFrom, true)
      if (spec !== null) view.dispatch(spec)
    })
    return pill
  }

  override ignoreEvent(): boolean {
    return true
  }
}

/** Hover chevron button rendered in the left margin of a foldable heading or code fence. */
class SectionFoldToggleWidget extends WidgetType {
  readonly headerFrom: number
  readonly folded: boolean

  constructor(headerFrom: number, folded: boolean) {
    super()
    this.headerFrom = headerFrom
    this.folded = folded
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof SectionFoldToggleWidget &&
      other.headerFrom === this.headerFrom &&
      other.folded === this.folded
    )
  }

  override toDOM(view: EditorView): HTMLElement {
    const button = document.createElement('span')
    button.className = this.folded
      ? 'cm-md-fold-toggle cm-md-fold-toggle-closed'
      : 'cm-md-fold-toggle'
    button.setAttribute('role', 'button')
    const label = this.folded ? 'Unfold section' : 'Fold section'
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-expanded', String(!this.folded))
    button.dataset.hint = label
    button.dataset.foldToggle = this.folded ? 'closed' : 'open'
    button.append(this.folded ? chevronRightIcon() : chevronDownIcon())
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
    })
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const spec = sectionFoldAtPos(view.state, this.headerFrom, this.folded)
      if (spec !== null) view.dispatch(spec)
    })
    return button
  }

  override ignoreEvent(): boolean {
    return true
  }
}

const foldableLineDeco = Decoration.line({ class: 'cm-md-foldable-line' })
const closedCodeLineDeco = Decoration.line({ class: 'cm-md-fold-code-closed' })

function buildState(entries: readonly ClosedEntry[]): SectionFoldState {
  if (entries.length === 0) return EMPTY_STATE
  const sorted = [...entries].sort((a, b) => a.headerFrom - b.headerFrom)
  const decos: Range<Decoration>[] = []
  const closed: ClosedSectionFold[] = []
  let coveredTo = -1

  for (const entry of sorted) {
    if (entry.to <= entry.from) continue
    // Nested closed fold inside an already-closed outer fold stays remembered in `entries`
    // so unfolding the outer fold restores the inner fold, while only the outer draws.
    if (entry.headerFrom <= coveredTo) continue
    coveredTo = entry.to
    closed.push({
      kind: entry.kind,
      at: entry.headerFrom,
      from: entry.from,
      to: entry.to,
      hiddenLines: entry.hiddenLines,
    })
    if (entry.kind === 'code') {
      decos.push(closedCodeLineDeco.range(entry.headerFrom))
    }
    decos.push(
      Decoration.replace({
        widget: new SectionFoldPillWidget(entry.headerFrom, entry.hiddenLines, entry.kind),
      }).range(entry.from, entry.to),
    )
  }

  return {
    entries: sorted,
    closed,
    decorations: Decoration.set(decos, true),
  }
}

/** True when any selection range lands strictly inside the hidden body `(entry.from, entry.to)`. */
function selectionInside(state: EditorState, entry: ClosedEntry): boolean {
  return state.selection.ranges.some((range) => {
    if (range.empty) return range.head > entry.from && range.head < entry.to
    return range.to > entry.from && range.from < entry.to
  })
}

const sectionFoldField = StateField.define<SectionFoldState>({
  create: () => EMPTY_STATE,
  update(value, tr: Transaction): SectionFoldState {
    const effects = tr.effects.filter((e) => e.is(foldEffect))
    if (value.entries.length === 0 && effects.length === 0) return value

    let entries: ClosedEntry[] = [...value.entries]
    let changed = false

    if (tr.docChanged && entries.length > 0) {
      const regions = scanFoldables(tr.state)
      const byHeader = new Map(regions.map((region) => [region.headerFrom, region]))
      const remapped: ClosedEntry[] = []
      const seen = new Set<number>()
      for (const entry of entries) {
        const mappedHeader = tr.changes.mapPos(entry.headerFrom, 1)
        const lineStart = tr.state.doc.lineAt(Math.min(mappedHeader, tr.state.doc.length)).from
        const region = byHeader.get(lineStart)
        if (region?.kind === entry.kind && !seen.has(region.headerFrom)) {
          seen.add(region.headerFrom)
          remapped.push(toEntry(tr.state.doc, region))
        }
      }
      entries = remapped
      changed = true
    }

    for (const effect of effects) {
      const cmd = effect.value
      if (cmd.kind === 'replace') {
        entries = [...cmd.entries]
        changed = true
      } else if (cmd.open) {
        const before = entries.length
        entries = entries.filter((entry) => entry.headerFrom !== cmd.headerFrom)
        if (entries.length !== before) changed = true
      } else {
        if (!entries.some((entry) => entry.headerFrom === cmd.headerFrom)) {
          const line = tr.state.doc.lineAt(Math.min(cmd.headerFrom, tr.state.doc.length)).number
          const region = foldableAtLine(tr.state, line)
          if (region !== null) {
            entries.push(toEntry(tr.state.doc, region))
            changed = true
          }
        }
      }
    }

    // Auto-open any closed fold whose hidden body receives a programmatic jump (Find, Go to Line,
    // Outline, Link jumps), while keeping folds closed during ordinary pointer/keyboard cursor moves.
    if (
      tr.selection !== undefined &&
      effects.length === 0 &&
      entries.length > 0 &&
      !tr.isUserEvent('select.pointer') &&
      !tr.isUserEvent('select.keyboard')
    ) {
      const kept = entries.filter((entry) => !selectionInside(tr.state, entry))
      if (kept.length !== entries.length) {
        entries = kept
        changed = true
      }
    }

    if (!changed) return value
    return buildState(entries)
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of(
      (view) => view.state.field(field, false)?.decorations ?? Decoration.none,
    ),
  ],
})

/** Viewport-only plugin that adds hover chevrons to foldable headings and opening code fences. */
class FoldTogglePlugin {
  decorations: DecorationSet = Decoration.none

  constructor(view: EditorView) {
    this.build(view)
  }

  update(update: ViewUpdate): void {
    const prev = update.startState.field(sectionFoldField, false)?.entries
    const next = update.state.field(sectionFoldField, false)?.entries
    if (
      update.docChanged ||
      update.viewportChanged ||
      prev !== next ||
      syntaxTree(update.startState) !== syntaxTree(update.state)
    ) {
      this.build(update.view)
    }
  }

  private build(view: EditorView): void {
    const state = view.state
    const field = state.field(sectionFoldField, false)
    if (field === undefined) {
      this.decorations = Decoration.none
      return
    }
    const closedHeaders = new Set(field.entries.map((entry) => entry.headerFrom))
    const decos: Range<Decoration>[] = []
    const seen = new Set<number>()

    for (const range of view.visibleRanges) {
      const startLine = state.doc.lineAt(range.from).number
      const endLine = state.doc.lineAt(range.to).number
      for (let n = startLine; n <= endLine; n++) {
        if (seen.has(n)) continue
        seen.add(n)
        const line = state.doc.line(n)
        const isClosed = closedHeaders.has(line.from)
        if (!isClosed && !visibleFoldableAtLine(state, n)) continue
        decos.push(foldableLineDeco.range(line.from))
        decos.push(
          Decoration.widget({
            widget: new SectionFoldToggleWidget(line.from, isClosed),
            side: -1,
          }).range(line.from),
        )
      }
    }
    this.decorations = Decoration.set(decos, true)
  }
}

const foldTogglePlugin = ViewPlugin.fromClass(FoldTogglePlugin, {
  decorations: (plugin) => plugin.decorations,
})

const sectionFoldTheme = EditorView.baseTheme({
  '.cm-md-foldable-line': {
    position: 'relative',
  },
  '.cm-md-fold-toggle': {
    position: 'absolute',
    left: '-1.2rem',
    // Align with the first line's vertical center even when a heading wraps onto 2+ lines.
    top: 'calc(var(--doc-line-height, 1.6) * 0.5em)',
    transform: 'translateY(-50%)',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '1.1rem',
    height: '1.1rem',
    borderRadius: 'var(--radius-sm, 0.25rem)',
    color: 'var(--muted-foreground)',
    cursor: 'pointer',
    opacity: '0',
    userSelect: 'none',
    transition: 'opacity 120ms ease, color 120ms ease, background-color 120ms ease',
  },
  '.cm-md-box-first > .cm-md-fold-toggle': {
    top: 'calc(var(--box-gap, 0.55em) + var(--box-pad, 0.3em) + 0.75em)',
  },
  '.cm-md-foldable-line:hover > .cm-md-fold-toggle, .cm-md-fold-toggle:hover, .cm-md-fold-toggle-closed':
    {
      opacity: '0.7',
    },
  '.cm-md-fold-toggle:hover': {
    opacity: '1',
    color: 'var(--foreground)',
    backgroundColor: 'var(--accent)',
  },
  '.cm-md-fold-pill': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: '0.45em',
    padding: '0 0.35em',
    borderRadius: 'var(--radius-sm, 0.25rem)',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--muted)',
    color: 'var(--muted-foreground)',
    height: '1.35em',
    verticalAlign: 'middle',
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'color 120ms ease, background-color 120ms ease, border-color 120ms ease',
  },
  '.cm-md-fold-pill:hover': {
    color: 'var(--foreground)',
    backgroundColor: 'var(--accent)',
  },
  // Folded code block in Live Preview / Reading view: complete all four rounded borders and
  // show the ellipsis icon vertically centered on the right in place of the copy icon, with
  // chrome appearing only on hover.
  '.cm-line.cm-md-box.cm-md-fold-code-closed': {
    paddingBottom: 'calc(var(--box-gap, 0.55em) + var(--box-pad, 0.3em))',
  },
  '.cm-line.cm-md-box.cm-md-fold-code-closed::before': {
    bottom: 'var(--box-gap, 0.55em)',
    borderBottom: '1px solid var(--box-border, var(--syntax-code-border))',
    borderBottomLeftRadius: 'var(--box-radius, calc(var(--radius) * 2))',
    borderBottomRightRadius: 'var(--box-radius, calc(var(--radius) * 2))',
  },
  '.cm-md-box.cm-md-fold-code-closed .cm-md-copy': {
    display: 'none',
  },
  '.cm-md-box.cm-md-fold-code-closed .cm-md-fold-pill': {
    position: 'absolute',
    right: '0.45em',
    top: '50%',
    transform: 'translateY(-50%)',
    height: '1.65rem',
    width: '1.65rem',
    padding: '0',
    marginLeft: '0',
    borderColor: 'transparent',
    backgroundColor: 'transparent',
  },
  '.cm-md-box.cm-md-fold-code-closed .cm-md-fold-pill:hover': {
    borderColor: 'var(--border)',
    backgroundColor: 'var(--accent)',
    color: 'var(--foreground)',
  },
})

/** Opens or closes the fold whose header starts at `headerFrom`. */
export function sectionFoldAtPos(
  state: EditorState,
  headerFrom: number,
  open?: boolean,
): TransactionSpec | null {
  const field = state.field(sectionFoldField, false)
  if (field === undefined) return null
  const currentlyClosed = field.entries.some((entry) => entry.headerFrom === headerFrom)
  const wantOpen = open ?? currentlyClosed
  if (wantOpen && !currentlyClosed) return null
  if (!wantOpen && currentlyClosed) return null

  if (wantOpen) {
    return { effects: foldEffect.of({ kind: 'set', headerFrom, open: true }) }
  }

  const line = state.doc.lineAt(Math.min(headerFrom, state.doc.length)).number
  const region = foldableAtLine(state, line)
  if (region === null) return null
  const inside = state.selection.ranges.some((r) => r.head > region.from && r.head <= region.to)
  return {
    effects: foldEffect.of({ kind: 'set', headerFrom: region.headerFrom, open: false }),
    ...(inside ? { selection: { anchor: region.headerTo } } : {}),
  }
}

/** Folds the innermost foldable heading or code block containing the caret. */
export function foldAtCaret(state: EditorState): TransactionSpec | null {
  const field = state.field(sectionFoldField, false)
  if (field === undefined) return null
  const closedHeaders = new Set(field.entries.map((e) => e.headerFrom))
  const region = foldableContaining(state, state.selection.main.head, closedHeaders)
  if (region === null) return null
  return sectionFoldAtPos(state, region.headerFrom, false)
}

/** Unfolds the closed fold at or containing the caret line. */
export function unfoldAtCaret(state: EditorState): TransactionSpec | null {
  const field = state.field(sectionFoldField, false)
  if (field === undefined || field.entries.length === 0) return null
  const line = state.doc.lineAt(state.selection.main.head)
  // First check a fold starting on this line (or Setext underline line).
  const onLine = field.entries.find(
    (entry) =>
      entry.headerFrom === line.from || (line.from >= entry.headerFrom && line.to <= entry.from),
  )
  if (onLine !== undefined) {
    return { effects: foldEffect.of({ kind: 'set', headerFrom: onLine.headerFrom, open: true }) }
  }
  // Otherwise unfold the innermost closed fold containing the caret.
  const enclosing = [...field.entries]
    .reverse()
    .find(
      (entry) =>
        state.selection.main.head >= entry.headerFrom && state.selection.main.head <= entry.to,
    )
  if (enclosing === undefined) return null
  return { effects: foldEffect.of({ kind: 'set', headerFrom: enclosing.headerFrom, open: true }) }
}

/** Toggles folding for the foldable section or code block at the caret. */
export function toggleFoldAtCaret(state: EditorState): TransactionSpec | null {
  const field = state.field(sectionFoldField, false)
  if (field === undefined) return null
  const line = state.doc.lineAt(state.selection.main.head)
  const onLine = field.entries.find(
    (entry) =>
      entry.headerFrom === line.from || (line.from >= entry.headerFrom && line.to <= entry.from),
  )
  if (onLine !== undefined) {
    return { effects: foldEffect.of({ kind: 'set', headerFrom: onLine.headerFrom, open: true }) }
  }
  return foldAtCaret(state)
}

/** Folds every foldable heading section and fenced code block in the document. */
export function foldAllSections(state: EditorState): TransactionSpec | null {
  if (state.field(sectionFoldField, false) === undefined) return null
  const regions = scanFoldables(state)
  if (regions.length === 0) return null
  const entries = regions.map((region) => toEntry(state.doc, region))
  const head = state.selection.main.head
  // If the caret sits inside a folded body, move it to the outermost enclosing header so the fold stays shut.
  const enclosing = entries.find((entry) => head > entry.from && head <= entry.to)
  return {
    effects: foldEffect.of({ kind: 'replace', entries }),
    ...(enclosing !== undefined ? { selection: { anchor: enclosing.from } } : {}),
  }
}

/** Unfolds every closed heading and code-block fold. */
export function unfoldAllSections(state: EditorState): TransactionSpec | null {
  const field = state.field(sectionFoldField, false)
  if (field === undefined || field.entries.length === 0) return null
  return { effects: foldEffect.of({ kind: 'replace', entries: [] }) }
}

const NO_FOLDS: readonly ClosedSectionFold[] = []

/** The currently visible closed section/code folds, sorted by position. */
export function closedSectionFolds(state: EditorState): readonly ClosedSectionFold[] {
  return state.field(sectionFoldField, false)?.closed ?? NO_FOLDS
}

/** True when a fold starting on `lineNumber` is currently closed. */
export function isSectionFoldedAtLine(state: EditorState, lineNumber: number): boolean {
  const field = state.field(sectionFoldField, false)
  if (field === undefined || lineNumber < 1 || lineNumber > state.doc.lines) return false
  const from = state.doc.line(lineNumber).from
  return field.entries.some((entry) => entry.headerFrom === from)
}

/** Whether `state` supports section folding (parsed Markdown). */
export function hasSectionFolding(state: EditorState): boolean {
  return state.field(sectionFoldField, false) !== undefined
}

/** Extension providing ephemeral heading and fenced code-block folding. */
export function sectionFolding(): Extension {
  return [sectionFoldField, foldTogglePlugin, sectionFoldTheme]
}
