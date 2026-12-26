/**
 * An index of things in a document that other places depend on however far away they are: the link
 * definitions (`definitions.ts`) and the footnotes (`footnotes.ts`). Each is a site on one line,
 * found in the text, since the parser stops some way past the screen. Where the parser has been, the
 * tree has the last word, so an example in a code block is no site.
 *
 * The index is read when something first asks, and never for a document where nothing does. From then
 * on an edit reads again only the lines it touches, and holds against the tree again the stretch whose
 * blocks can read differently after it.
 */
import { syntaxTree } from '@codemirror/language'
import { StateField, type EditorState, type Text, type Transaction } from '@codemirror/state'
import { agreeFrom, enclose, widen, type Span } from './livePreview/blocks/reach'
import { pageOf } from './pageOf'

export interface Site extends Span {
  /** The label, normalized. */
  readonly label: string
}

/** What to look for, and what the document as a whole says about it. */
export interface SiteRules<S extends Site, As, Facts> {
  /** The sites on the line `text`, which starts at `start`. */
  readonly read: (text: string, start: number) => readonly S[]
  /** What the tree has where `site` is, or null when it is no site. */
  readonly confirm: (state: EditorState, site: S) => As | null
  /** What `site` is taken for where the parser has not been. */
  readonly guess: (site: S) => As | null
  /** What the sites come to. Kept while no site comes, goes or changes, so it holds no positions. */
  readonly derive: (sites: readonly Known<S, As>[]) => Facts
  /** The labels that mean something else in `now` than in `before`, given those whose sites changed. */
  readonly compare: (before: Facts, now: Facts, touched: ReadonlySet<string>) => string[]
  /** Told how many lines were read, for the tests. */
  readonly onRead?: (lines: number) => void
}

/** A site with what it is, which is null for text that only looks like one. */
export type Known<S, As> = S & { readonly as: As | null }

const NONE: ReadonlySet<string> = new Set()

class Index<S extends Site, As, Facts> {
  /** Null until something asks. */
  sites: readonly Known<S, As>[] | null = null
  /** How far the parser was when the sites were last held against the tree. */
  parsedTo = 0
  /** The labels that mean something else than before the last transaction. */
  changed: ReadonlySet<string> = NONE
  facts: { readonly value: Facts } | null = null
}

export interface SiteIndex<S extends Site, As, Facts> {
  /** Keeps the index through edits. A state without it has its text read whole for every version. */
  readonly field: StateField<Index<S, As, Facts>>
  readonly facts: (state: EditorState) => Facts
  /** The sites in the order of the document. */
  readonly sites: (state: EditorState) => readonly Known<S, As>[]
  /** The labels that the transaction to `state` gave another meaning. */
  readonly changed: (state: EditorState) => ReadonlySet<string>
}

export function siteIndex<S extends Site, As, Facts>(
  rules: SiteRules<S, As, Facts>,
): SiteIndex<S, As, Facts> {
  type Found = Known<S, As>
  type Own = Index<S, As, Facts>

  const judge = (state: EditorState, site: S): As | null =>
    syntaxTree(state).length < site.to ? rules.guess(site) : rules.confirm(state, site)

  const readLines = (state: EditorState, first: number, last: number): Found[] => {
    const found: Found[] = []
    let at = state.doc.line(first).from
    for (const text of state.doc.iterLines(first, last + 1)) {
      for (const site of rules.read(text, at)) found.push({ ...site, as: judge(state, site) })
      at += text.length + 1
    }
    rules.onRead?.(last - first + 1)
    return found
  }

  const factsOf = (index: Own): Facts => {
    index.facts ??= { value: rules.derive(index.sites ?? []) }
    return index.facts.value
  }

  const next = (
    sites: readonly Found[],
    parsedTo: number,
    before: Own,
    touched: ReadonlySet<string>,
  ): Own => {
    const index: Own = new Index()
    index.sites = sites
    index.parsedTo = parsedTo
    if (touched.size === 0) {
      index.facts = before.facts
      return index
    }
    const changed = rules.compare(factsOf(before), factsOf(index), touched)
    if (changed.length > 0) index.changed = new Set(changed)
    return index
  }

  const update = (value: Own, tr: Transaction): Own => {
    const { state, startState, changes } = tr
    if (value.sites === null) return tr.docChanged ? new Index() : value
    const treeTo = syntaxTree(state).length
    if (!tr.docChanged && treeTo <= value.parsedTo)
      return value.changed.size === 0 ? value : next(value.sites, value.parsedTo, value, NONE)

    let { sites } = value
    /** The labels whose sites came, went or turned out to be something else. */
    const touched = new Set<string>()
    /** Where sites are held against the tree again. */
    const doubtful: Span[] = []
    let known = value.parsedTo
    if (tr.docChanged) {
      const found: Found[] = []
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
      const kept: Found[] = []
      const gone: Found[] = []
      for (const site of sites) {
        const from = changes.mapPos(site.from, 1)
        const to = changes.mapPos(site.to, -1)
        // A site is within one line, so one that shares a line with a change was read again.
        if (reread.some((span) => from <= span.to && to >= span.from)) gone.push(site)
        else kept.push(from === site.from ? site : { ...site, from, to })
      }
      // Typing beside a site reads it again and finds the same: nothing has changed then.
      if (!sameSites(gone, found)) for (const site of [...gone, ...found]) touched.add(site.label)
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
      const as = rules.confirm(state, site)
      if (as === site.as) return site
      touched.add(site.label)
      return { ...site, as }
    })
    return next(sites, treeTo, value, touched)
  }

  const field = StateField.define<Own>({ create: () => new Index(), update })
  const readOnce = new WeakMap<Text, Own>()

  /** The index of the document, for a state that draws a part of it too. */
  const read = (asked: EditorState): Own => {
    const state = asked.facet(pageOf)?.state() ?? asked
    let index = state.field(field, false)
    if (index === undefined) {
      index = readOnce.get(state.doc) ?? new Index()
      readOnce.set(state.doc, index)
    }
    if (index.sites === null) {
      index.sites = readLines(state, 1, state.doc.lines)
      index.parsedTo = syntaxTree(state).length
    }
    return index
  }

  return {
    field,
    facts: (state) => factsOf(read(state)),
    sites: (state) => read(state).sites ?? [],
    changed: (state) => state.field(field, false)?.changed ?? NONE,
  }
}

/** Whether two runs of sites say the same, wherever they are. */
function sameSites(a: readonly Site[], b: readonly Site[]): boolean {
  const said = (sites: readonly Site[]): string =>
    JSON.stringify(sites.map((site) => ({ ...site, from: 0, to: 0 })))
  return a.length === b.length && said(a) === said(b)
}
