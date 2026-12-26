/**
 * The link definitions of a document (`[label]: address "title"`), by label, for reference links and
 * images (issue #47). Read `siteIndex.ts` for how they are found and kept through edits.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { siteIndex, type Site } from './siteIndex'

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

export interface Definition {
  /** The address as written, angle brackets included. Not yet trusted. */
  readonly target: string
  readonly title: string | null
}

/** A line with the form of a definition. */
interface DefinitionSite extends Site, Definition {
  /** True when it stands where one can with nothing known of the lines around it. */
  readonly plain: boolean
}

const LINE = new RegExp(
  [
    // Quote marks, indentation and a list marker.
    /^([ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?)/,
    // `[^label]:` starts a footnote, unless there is a blank in it.
    /\[(?!\^[^[\]\s]+\])((?:[^[\]\\]|\\.)+)\]:/,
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

function read(text: string, start: number): DefinitionSite[] {
  if (!text.includes(']:')) return []
  const match = LINE.exec(text)
  const [, lead = '', name = '', target = '', title] = match ?? []
  const label = normalizeLabel(name)
  if (match === null || label === '') return []
  return [
    {
      from: start + lead.length,
      to: start + text.trimEnd().length,
      label,
      target,
      title: title === undefined ? null : title.slice(1, -1),
      plain: /^ {0,3}$/.test(lead),
    },
  ]
}

/** How many lines have been read for definitions, for the tests. */
export const definitionReads = { lines: 0 }

const index = siteIndex<DefinitionSite, true, ReadonlyMap<string, Definition>>({
  read,
  confirm(state, site) {
    for (
      let node: SyntaxNode | null = syntaxTree(state).resolveInner(site.from, 1);
      node !== null;
      node = node.parent
    )
      if (node.name === 'LinkReference') return node.from === site.from ? true : null
    return null
  },
  guess: (site) => (site.plain ? true : null),
  /** The first definition of a label is the one that counts. */
  derive(sites) {
    const labels = new Map<string, Definition>()
    for (const site of sites)
      if (site.as !== null && !labels.has(site.label)) labels.set(site.label, site)
    return labels
  },
  compare: (before, now, touched) =>
    [...touched].filter((label) => {
      const [old, last] = [before.get(label), now.get(label)]
      return old?.target !== last?.target || old?.title !== last?.title
    }),
  onRead(lines) {
    definitionReads.lines += lines
  },
})

export const definitionField = index.field

/** What `label` is defined as, or null. */
export function definitionOf(state: EditorState, label: string): Definition | null {
  const wanted = normalizeLabel(label)
  return wanted === '' ? null : (index.facts(state).get(wanted) ?? null)
}

/** The labels, normalized, that the transaction to `state` defined, removed or gave another meaning. */
export const changedDefinitions = index.changed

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
