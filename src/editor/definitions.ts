/**
 * The link definitions of a document (`[label]: address "title"`), by label, for reference links and
 * images (issue #47). They can be anywhere, mostly at the end of the file, so they are found in the
 * text: the parser stops some way past the screen. Where the parser has been, the tree has the last
 * word, so an example in a code block is no definition.
 *
 * The index is read when something first asks for a label, and never for a document where nothing
 * does. From then on an edit reads again only the lines it touches and the stretch whose blocks can
 * read differently after it.
 */
import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Text, type Transaction } from '@codemirror/state'
import { agreeFrom, enclose, widen, type Span } from './livePreview/blocks/reach'

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

export interface Definition {
  /** The address as written, angle brackets included. Not yet trusted. */
  readonly target: string
  readonly title: string | null
}

/** A line with the form of a definition. */
interface Site extends Span, Definition {
  /** The label, normalized. */
  readonly label: string
  /** True when it stands where one can with nothing known of the lines around it. */
  readonly plain: boolean
  /** Whether it is one, by the tree, or by `plain` where the parser has not been. */
  readonly real: boolean
}

const LINE = new RegExp(
  [
    // Quote marks, indentation and a list marker.
    /^([ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?)/,
    /\[((?:[^[\]\\]|\\.)+)\]:/,
    /[ \t]*(<[^<>]*>|[^\s<]\S*)/,
    /(?:[ \t]+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*$/,
  ]
    .map((part) => part.source)
    .join(''),
)

/** Collapses whitespace and case the way CommonMark matches a reference label. */
export function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase()
}

function siteOf(text: string, start: number): Omit<Site, 'real'> | null {
  if (!text.includes(']:')) return null
  const match = LINE.exec(text)
  const [, lead = '', name = '', target = '', title] = match ?? []
  const label = normalizeLabel(name)
  if (match === null || label === '') return null
  return {
    from: start + lead.length,
    to: start + text.trimEnd().length,
    label,
    target,
    title: title === undefined ? null : title.slice(1, -1),
    plain: /^ {0,3}$/.test(lead),
  }
}

/** Whether the tree has a definition where `site` is. */
function confirmed(state: EditorState, site: Omit<Site, 'real'>): boolean {
  const tree = syntaxTree(state)
  if (tree.length < site.to) return site.plain
  for (
    let node: SyntaxNode | null = tree.resolveInner(site.from, 1);
    node !== null;
    node = node.parent
  )
    if (node.name === 'LinkReference') return node.from === site.from
  return false
}

/** How many lines have been read for definitions, for the tests. */
export const definitionReads = { lines: 0 }

/** The sites on the lines from `first` to `last`. */
function readLines(state: EditorState, first: number, last: number): Site[] {
  const sites: Site[] = []
  let at = state.doc.line(first).from
  for (const text of state.doc.iterLines(first, last + 1)) {
    definitionReads.lines++
    const site = siteOf(text, at)
    if (site !== null) sites.push({ ...site, real: confirmed(state, site) })
    at += text.length + 1
  }
  return sites
}

const NONE: ReadonlySet<string> = new Set()

class Index {
  /** Null until something asks. */
  sites: readonly Site[] | null = null
  /** How far the parser was when the sites were last held against the tree. */
  parsedTo = 0
  /** The labels that mean something else than before the last transaction. */
  changed: ReadonlySet<string> = NONE
  #labels: ReadonlyMap<string, Definition> | null = null

  /** The first definition of each label, which is the one that counts. */
  get labels(): ReadonlyMap<string, Definition> {
    if (this.#labels === null) {
      const labels = new Map<string, Definition>()
      for (const site of this.sites ?? [])
        if (site.real && !labels.has(site.label)) labels.set(site.label, site)
      this.#labels = labels
    }
    return this.#labels
  }

  static of(
    sites: readonly Site[],
    parsedTo: number,
    before?: Index,
    touched?: Set<string>,
  ): Index {
    const index = new Index()
    index.sites = sites
    index.parsedTo = parsedTo
    if (before === undefined || touched === undefined) return index
    if (touched.size === 0) {
      index.#labels = before.labels
      return index
    }
    const changed = [...touched].filter((label) => {
      const [old, now] = [before.labels.get(label), index.labels.get(label)]
      return old?.target !== now?.target || old?.title !== now?.title
    })
    if (changed.length > 0) index.changed = new Set(changed)
    return index
  }

  read(state: EditorState): this {
    if (this.sites === null) {
      this.sites = readLines(state, 1, state.doc.lines)
      this.parsedTo = syntaxTree(state).length
    }
    return this
  }
}

function update(value: Index, tr: Transaction): Index {
  const { state, startState, changes } = tr
  if (value.sites === null) return tr.docChanged ? new Index() : value
  const treeTo = syntaxTree(state).length
  if (!tr.docChanged && treeTo <= value.parsedTo)
    return value.changed.size === 0
      ? value
      : Index.of(value.sites, value.parsedTo, value, new Set())

  let { sites } = value
  /** The labels whose sites came, went or turned out to be something else. */
  const touched = new Set<string>()
  /** Where sites are held against the tree again. */
  const doubtful: Span[] = []
  let known = value.parsedTo
  if (tr.docChanged) {
    const found: Site[] = []
    const reread: Span[] = []
    changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
      const span = widen(state, fromB, toB, 0)
      const last = reread.at(-1)
      // Two changes on one line are read once.
      if (last !== undefined && span.from <= last.to) {
        if (span.to <= last.to) return
        span.from = Math.min(state.doc.length, last.to + 1)
      }
      reread.push(span)
      const { doc } = state
      found.push(...readLines(state, doc.lineAt(span.from).number, doc.lineAt(span.to).number))
    })
    const kept: Site[] = []
    for (const site of sites) {
      const from = changes.mapPos(site.from, 1)
      const to = changes.mapPos(site.to, -1)
      // A site is one line, so one that shares a line with a change was read again.
      if (reread.some((span) => from <= span.to && to >= span.from)) touched.add(site.label)
      else kept.push(from === site.from ? site : { ...site, from, to })
    }
    for (const site of found) touched.add(site.label)
    sites = found.length === 0 ? kept : [...kept, ...found].sort((a, b) => a.from - b.from)
    known = Math.min(changes.mapPos(known, -1), treeTo)
    if (sites.length > 0) {
      changes.iterChangedRanges((fromA, toA, fromB, toB) => {
        const after = enclose(state, widen(state, fromB, toB, 1))
        const before = enclose(startState, widen(startState, fromA, toA, 1))
        const to = Math.max(after.to, changes.mapPos(before.to, 1))
        doubtful.push({
          from: Math.min(after.from, changes.mapPos(before.from, -1)),
          to: agreeFrom(tr, to, known),
        })
      })
    }
  }
  if (treeTo > known) doubtful.push({ from: known, to: treeTo })
  sites = sites.map((site) => {
    if (site.to > treeTo || !doubtful.some(({ from, to }) => site.from <= to && site.to >= from))
      return site
    const real = confirmed(state, site)
    if (real === site.real) return site
    touched.add(site.label)
    return { ...site, real }
  })
  return Index.of(sites, treeTo, value, touched)
}

/** Keeps the index through edits. A state without it has its text read whole for every version. */
export const definitionField = StateField.define<Index>({ create: () => new Index(), update })

const readOnce = new WeakMap<Text, Index>()

/** What `label` is defined as, or null. */
export function definitionOf(state: EditorState, label: string): Definition | null {
  const wanted = normalizeLabel(label)
  if (wanted === '') return null
  let index = state.field(definitionField, false)
  if (index === undefined) {
    index = readOnce.get(state.doc) ?? new Index()
    readOnce.set(state.doc, index)
  }
  return index.read(state).labels.get(wanted) ?? null
}

/** The labels, normalized, that the transaction to `state` defined, removed or gave another meaning. */
export function changedDefinitions(state: EditorState): ReadonlySet<string> {
  return state.field(definitionField, false)?.changed ?? NONE
}

/**
 * The label a `Link` or `Image` node with no address of its own refers to: that of `[text][label]`, or
 * the text itself in `[label][]` and `[label]`.
 */
export function referenceLabel(state: EditorState, node: SyntaxNode): string {
  const label = node.getChild('LinkLabel')
  if (label !== null && label.to - label.from > 2)
    return state.sliceDoc(label.from + 1, label.to - 1)
  const [open, close] = node.getChildren('LinkMark')
  return open === undefined || close === undefined ? '' : state.sliceDoc(open.to, close.from)
}
