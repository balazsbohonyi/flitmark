/**
 * Folds whose body holds blank lines (issue #34). A blank line ends an HTML block, so the `<details>`
 * and the `</details>` of such a fold are in two blocks, with Markdown between them. This finds those
 * tags and pairs them the way a browser does with GitHub's page: in document order, each closing tag
 * with the nearest open fold, whatever list item the closing tag is in. A fold with no closing tag
 * ends with what holds it: its list item or the document. Tags in a quote are not read, as no HTML in a
 * quote is drawn, and the parser does not end an HTML block at an empty line of a quote.
 *
 * A fold that is whole inside one HTML block is not one of these: htmlModel.ts draws it.
 */
import { syntaxTree } from '@codemirror/language'
import type { ChangeDesc, EditorState } from '@codemirror/state'
import { frontmatterEnd } from '../frontmatter'
import type { HtmlNode } from '../blocks/htmlModel'

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode']

/** A tag with no partner in its own block. Positions count from the start of the block. */
export interface FoldTag {
  readonly from: number
  readonly to: number
  readonly opens: boolean
  /** The `open` attribute of an opening tag. */
  readonly open: boolean
}

/** What is read from one block, kept while no edit touches the block. */
export interface FoldText {
  /** The closing tags first, then the opening ones: any others would be partners. */
  readonly tags: readonly FoldTag[]
  /** What was drawn of its pieces, by their text. */
  readonly models: Map<string, HtmlNode[] | null>
}

/** A block of HTML, or a closing tag in a paragraph, with tags whose partner is elsewhere. */
export interface FoldSite {
  readonly from: number
  readonly to: number
  readonly text: FoldText
}

export interface FoldPlace {
  readonly site: number
  readonly tag: number
}

export interface FoldPair {
  readonly open: FoldPlace
  /** Null for a fold with no closing tag. */
  readonly close: FoldPlace | null
  /** The end of the closing tag, or of what holds the fold. */
  readonly end: number
  /** True while no closing tag is found and the parser has not read the text to its end. */
  readonly unread: boolean
}

const DETAILS = /<(\/?)details(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/gi
const HAS_DETAILS = /<\/?details[\s/>]/i
/** What a browser reads as text and not as tags. */
const NOT_TAGS =
  /<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title|xmp|noscript|iframe)\b[\s\S]*?(?:<\/\1\s*>|$)/gi
const CLOSING = /^<\/details\s*>$/i
const OPENING = /^<details[\s/>]/i

/** `text` with comments and the like as blanks, so what is left keeps its place. */
export function withoutComments(text: string): string {
  return text.replace(NOT_TAGS, (found) => ' '.repeat(found.length))
}

/** The `<details>` tags of `text` that have no partner in it. */
export function loneTags(text: string): FoldTag[] {
  if (!HAS_DETAILS.test(text)) return []
  const closing: FoldTag[] = []
  const open: FoldTag[] = []
  for (const match of withoutComments(text).matchAll(DETAILS)) {
    const from = match.index
    const to = from + match[0].length
    if (match[1] === '/') {
      if (open.pop() === undefined) closing.push({ from, to, opens: false, open: false })
      continue
    }
    const attributes = (match[2] ?? '').replace(/"[^"]*"|'[^']*'/g, '""')
    open.push({ from, to, opens: true, open: /(?:^|[\s"/])open(?=[\s=/]|$)/i.test(attributes) })
  }
  return [...closing, ...open]
}

/** The nodes that can hold HTML blocks, or a closing tag in a line of text. */
const HOLDERS = new Set(['Document', 'BulletList', 'OrderedList', 'ListItem', 'Task'])

/** Every site in the blocks that overlap `[from, to]`, in order. */
export function scanFoldSites(state: EditorState, from: number, to: number): FoldSite[] {
  const sites: FoldSite[] = []
  const { doc } = state
  const front = frontmatterEnd(doc) ?? -1
  /** How many `<details>` are open in the paragraph being read. */
  let open = 0
  syntaxTree(state).iterate({
    from,
    to,
    enter(node) {
      if (node.from < front && node.name !== 'Document') return false
      if (node.name === 'Paragraph' || node.name === 'Task') {
        open = 0
        return
      }
      if (HOLDERS.has(node.name)) return
      if (node.name === 'HTMLBlock') {
        const tags = loneTags(doc.sliceString(node.from, node.to))
        if (tags.length > 0)
          sites.push({ from: node.from, to: node.to, text: { tags, models: new Map() } })
      } else if (node.name === 'HTMLTag') {
        const tag = doc.sliceString(node.from, node.to)
        if (OPENING.test(tag)) open++
        else if (CLOSING.test(tag) && --open < 0) {
          open = 0
          const tags = [{ from: 0, to: node.to - node.from, opens: false, open: false }]
          sites.push({ from: node.from, to: node.to, text: { tags, models: new Map() } })
        }
      }
      return false
    },
  })
  return sites
}

/** `sites` along `changes`, without the ones an edit touched. */
export function mapFoldSites(sites: readonly FoldSite[], changes: ChangeDesc): FoldSite[] {
  return sites.flatMap((site) =>
    changes.touchesRange(site.from, site.to) !== false
      ? []
      : [{ ...site, from: changes.mapPos(site.from, 1), to: changes.mapPos(site.to, -1) }],
  )
}

/** The end of the list item that holds the block at `pos`, or null for the document. */
function holderEnd(state: EditorState, pos: number): number | null {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1)
  while (node !== null && node.name !== 'ListItem') node = node.parent
  return node?.to ?? null
}

/** The folds that `sites` make, by the place of their opening tags. */
export function pairFolds(state: EditorState, sites: readonly FoldSite[]): FoldPair[] {
  const pairs: FoldPair[] = []
  const stack: { place: FoldPlace; limit: number | null }[] = []
  const read = syntaxTree(state).length
  const wholeRead = read >= state.doc.length
  const endWith = (item: { place: FoldPlace; limit: number | null }): void => {
    const end = item.limit ?? state.doc.length
    pairs.push({ open: item.place, close: null, end, unread: !wholeRead && end >= read })
  }
  sites.forEach((site, at) => {
    // A fold does not outlive the list item it starts in.
    for (let last = stack.at(-1); last !== undefined; last = stack.at(-1)) {
      if (last.limit === null || last.limit > site.from) break
      endWith(last)
      stack.pop()
    }
    site.text.tags.forEach((tag, index) => {
      const place = { site: at, tag: index }
      if (tag.opens) {
        stack.push({ place, limit: holderEnd(state, site.from) })
        return
      }
      const open = stack.pop()
      if (open !== undefined)
        pairs.push({ open: open.place, close: place, end: site.from + tag.to, unread: false })
    })
  })
  for (const left of stack) endWith(left)
  return pairs.sort((a, b) => a.open.site - b.open.site || a.open.tag - b.open.tag)
}
