/**
 * GitHub's callouts (issue #42): a block quote that starts with `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`,
 * `[!WARNING]` or `[!CAUTION]`. The parser knows no such thing: it reads the marker as a link with no
 * address, in a paragraph of the quote. `calloutOf` answers for a quote what GitHub's renderer does
 * (asked on 2026-12-25; the texts are in tests/editor/callouts.test.ts), which is stricter than it
 * looks: the marker is alone on its line, something to show follows it, and nothing is around the
 * quote, a fold included.
 */
import type { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { WidgetType } from '@codemirror/view'
import { definitionOf } from '../definitions'
import { icon } from './codeCopy'
import { insideFold } from './folds/around'

type SyntaxNode = ReturnType<ReturnType<typeof syntaxTree>['resolve']>

export type CalloutType = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export const CALLOUT_TITLES: Readonly<Record<CalloutType, string>> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
}

export const CALLOUT_TYPES = Object.keys(CALLOUT_TITLES) as readonly CalloutType[]

/** The icons, from Lucide 1.70: the ones closest to those GitHub uses. */
const ICONS: Readonly<Record<CalloutType, readonly Record<string, string>[]>> = {
  // info
  note: [{ tag: 'circle', cx: '12', cy: '12', r: '10' }, { d: 'M12 16v-4' }, { d: 'M12 8h.01' }],
  // lightbulb
  tip: [
    {
      d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5',
    },
    { d: 'M9 18h6' },
    { d: 'M10 22h4' },
  ],
  // message-square-exclamation-point
  important: [
    {
      d: 'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z',
    },
    { d: 'M12 15h.01' },
    { d: 'M12 7v4' },
  ],
  // triangle-exclamation-point
  warning: [
    { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3' },
    { d: 'M12 9v4' },
    { d: 'M12 17h.01' },
  ],
  // octagon-exclamation-point
  caution: [
    { d: 'M12 16h.01' },
    { d: 'M12 8v4' },
    {
      d: 'M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z',
    },
  ],
}

export interface Callout {
  readonly type: CalloutType
  /** The marker, from its bracket to the end of its line. */
  readonly from: number
  readonly to: number
}

/** The marker and what may follow it on its line: blanks, and the backslash of a hard break. */
const MARKER = /^\[!(note|tip|important|warning|caution)\][ \t]*\\?$/i

/** Children of a quote that show nothing, so a marker with only these after it has no body. */
const SHOWS_NOTHING = new Set(['QuoteMark', 'CommentBlock', 'LinkReference'])

/** The callout a `Blockquote` node is, or null for a plain quote. */
export function calloutOf(state: EditorState, quote: SyntaxNode): Callout | null {
  if (quote.name !== 'Blockquote' || quote.parent?.name !== 'Document') return null
  let first = quote.firstChild
  while (first?.name === 'QuoteMark') first = first.nextSibling
  if (first?.name !== 'Paragraph') return null
  const line = state.doc.lineAt(first.from)
  const type = MARKER.exec(state.doc.sliceString(first.from, line.to))?.[1]?.toLowerCase()
  if (type === undefined) return null
  let body = first.to > line.to
  for (let next = first.nextSibling; next !== null && !body; next = next.nextSibling)
    body = !SHOWS_NOTHING.has(next.name)
  if (!body) return null
  // The quote starts on its own line in a split fold, so to the parser nothing is around it.
  if (insideFold(state, quote.from)) return null
  // With `[!note]: address` somewhere the marker is an ordinary link.
  if (definitionOf(state, `!${type}`) !== null) return null
  return { type: type as CalloutType, from: first.from, to: line.to }
}

/** The callout whose marker is the link `link`, or null for any other link. */
export function calloutAtMarker(state: EditorState, link: SyntaxNode): Callout | null {
  const quote = link.parent?.name === 'Paragraph' ? link.parent.parent : null
  if (quote?.name !== 'Blockquote') return null
  const callout = calloutOf(state, quote)
  return callout?.from === link.from ? callout : null
}

/** The icon and the title, in place of the marker. */
export class CalloutWidget extends WidgetType {
  readonly type: CalloutType

  constructor(type: CalloutType) {
    super()
    this.type = type
  }

  override eq(other: WidgetType): boolean {
    return other instanceof CalloutWidget && other.type === this.type
  }

  override toDOM(): HTMLElement {
    const title = document.createElement('span')
    title.className = 'cm-md-callout-title'
    title.append(icon(ICONS[this.type]), document.createTextNode(CALLOUT_TITLES[this.type]))
    return title
  }

  // A press on the title is a press on the text: it puts the caret on the line, which shows the marker.
  override ignoreEvent(): boolean {
    return false
  }
}
