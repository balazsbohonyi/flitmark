/**
 * The footnotes of a document (issue #48): which labels are defined, and the number each one gets.
 * They are numbered by first use from the start of the document, as on GitHub, where a use inside
 * another footnote counts at its place in the text. The first definition of a label is the one that
 * counts. Read `siteIndex.ts` for how this is kept through edits.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { normalizeLabel } from './definitions'
import { headingText } from './headingSlug'
import { pageOf } from './pageOf'
import { siteIndex, type Site } from './siteIndex'

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

type Kind = 'definition' | 'use'

interface FootnoteSite extends Site {
  /** True at the start of a line, with the colon a definition has. */
  readonly leads: boolean
  /** True for one that `leads` with nothing around it. */
  readonly plain: boolean
}

/** A footnote among the labels a table uses, beside those of link definitions. */
export const footnoteUse = (label: string): string => `footnote ${label}`

const SITE = /\[\^([^[\]\s]+)\]/g
const LEAD = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*$/

function read(text: string, start: number): FootnoteSite[] {
  if (!text.includes('[^')) return []
  return [...text.matchAll(SITE)].map((match) => {
    const [all, name = ''] = match
    const lead = text.slice(0, match.index)
    const leads = text[match.index + all.length] === ':' && LEAD.test(lead)
    return {
      from: start + match.index,
      to: start + match.index + all.length + (leads ? 1 : 0),
      label: normalizeLabel(name),
      leads,
      plain: leads && /^ {0,3}$/.test(lead),
    }
  })
}

const NODES: Readonly<Record<string, Kind>> = {
  FootnoteLabel: 'definition',
  FootnoteReference: 'use',
}

/** The reference or label that starts at `from`, not the bracket it starts with. */
function nodeAt(state: EditorState, from: number): SyntaxNode | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1)
  while (node !== null && node.from === from && NODES[node.name] === undefined) node = node.parent
  return node?.from === from ? node : null
}

/**
 * A label with a number: its first use and its first definition, as how many sites stand before each.
 * That holds while no site comes or goes, wherever the text moves them.
 */
interface Numbered {
  readonly number: number
  readonly use: number
  readonly definition: number
}

const index = siteIndex<FootnoteSite, Kind, ReadonlyMap<string, Numbered>>({
  read,
  confirm: (state, site) => {
    const node = nodeAt(state, site.from)
    return node === null ? null : (NODES[node.name] ?? null)
  },
  guess: (site) => (site.plain ? 'definition' : 'use'),
  derive(sites) {
    const defined = new Map<string, number>()
    for (const [n, { as, label }] of sites.entries())
      if (as === 'definition' && !defined.has(label)) defined.set(label, n)
    const numbers = new Map<string, Numbered>()
    for (const [use, { as, label }] of sites.entries()) {
      const definition = defined.get(label)
      if (as === 'use' && definition !== undefined && !numbers.has(label))
        numbers.set(label, { number: numbers.size + 1, use, definition })
    }
    return numbers
  },
  // One footnote more or less moves the numbers of those after it.
  compare: (before, now) =>
    [...new Set([...before.keys(), ...now.keys()])].filter(
      (label) => before.get(label)?.number !== now.get(label)?.number,
    ),
})

export const footnoteField = index.field

/** The labels whose number the transaction to `state` changed, gave or took. */
export const renumberedFootnotes = index.changed

/** The label of a `FootnoteReference` or `FootnoteLabel` node, normalized. */
export function footnoteLabelOf(state: EditorState, node: SyntaxNode): string {
  return normalizeLabel(state.sliceDoc(node.from, node.to).replace(/^\[\^|\]:?$/g, ''))
}

export interface Footnote {
  readonly number: number
  readonly label: string
  /** True for a reference, false for the start of the definition. */
  readonly use: boolean
  /** The text of the definition for a reference, and the first reference for a definition. */
  readonly leadsTo: number
}

/**
 * The footnote whose `FootnoteReference` or `FootnoteLabel` is `node`, or null for any other node. Null
 * too for a reference to nothing, and for a definition that nothing uses or that is not the first.
 */
export function footnoteAt(state: EditorState, node: SyntaxNode): Footnote | null {
  const kind = NODES[node.name]
  if (kind === undefined) return null
  const label = footnoteLabelOf(state, node)
  // Looked up and not searched for: a page of numbers asks this on every key.
  const found = index.facts(state).get(label)
  if (found === undefined) return null
  const { number } = found
  const sites = index.sites(state)
  const definition = sites[found.definition]
  if (definition === undefined) return null
  const page = state.facet(pageOf)
  if (kind === 'use') {
    const line = (page?.state() ?? state).doc.lineAt(definition.to)
    const blanks = /^[ \t]*/.exec(line.text.slice(definition.to - line.from))?.[0].length ?? 0
    return { number, label, use: true, leadsTo: definition.to + blanks }
  }
  const from = page?.place(node.from) ?? node.from
  if (definition.from !== from) return null
  return { number, label, use: false, leadsTo: sites[found.use]?.from ?? from }
}

/**
 * What the numbers of the footnotes are, the same object for as long as no footnote or use comes, goes or
 * changes, wherever the text moves them.
 */
export const footnoteNumbering = (state: EditorState): object => index.facts(state)

/** The definitions that have a number, in the order of the numbers, with where they start. */
export function* numberedDefinitions(
  state: EditorState,
): Generator<{ readonly label: string; readonly from: number }> {
  const sites = index.sites(state)
  for (const [label, { definition }] of index.facts(state)) {
    const site = sites[definition]
    if (site !== undefined) yield { label, from: site.from }
  }
}

/** The `FootnoteDefinition` whose label starts at `from`, or null where the parser has not been. */
export function definitionNode(state: EditorState, from: number): SyntaxNode | null {
  return syntaxTree(state).length <= from ? null : (nodeAt(state, from)?.parent ?? null)
}

/** The most of a definition a hint shows, and the most of its source read for that. */
const HINT_MAX = 300
const SOURCE_MAX = 2000

/** What the footnote says, as plain text on one line, cut when it is long. */
export function footnoteText(asked: EditorState, label: string): string {
  const state = asked.facet(pageOf)?.state() ?? asked
  const found = index.facts(state).get(label)
  const site = found && index.sites(state)[found.definition]
  if (site === undefined) return ''
  const { doc } = state
  const tree = syntaxTree(state)
  let end = doc.lineAt(site.from).to
  if (tree.length > site.to) end = Math.max(end, nodeAt(state, site.from)?.parent?.to ?? end)
  const source = doc.sliceString(site.to, Math.min(end, site.to + SOURCE_MAX))
  // Without the indentation of its later lines, which would read as code.
  const text = headingText(source.replace(/^[ \t]+/gm, ''))
    .replace(/\s+/g, ' ')
    .trim()
  const letters = [...text]
  return letters.length > HINT_MAX ? `${letters.slice(0, HINT_MAX).join('').trimEnd()}…` : text
}
