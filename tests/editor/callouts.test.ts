// @vitest-environment jsdom
/** Issue #42 (ISC-1624 to ISC-1627, ISC-1630, ISC-1631): GitHub's callouts in live preview. */
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { linkAt } from '@/editor/links'
import { livePreview } from '@/editor/livePreview'
import { CALLOUT_TITLES, type CalloutType } from '@/editor/livePreview/callout'
import { scanPreview } from '@/editor/livePreview/scan'
import { lineClasses, markedText, rendered, scanAll, stateOf } from '../helpers/preview'

const TYPES = Object.keys(CALLOUT_TITLES) as CalloutType[]
const views: EditorView[] = []

afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
})

/** A mounted live preview of `doc` with the caret at `caret` (its end when left out). */
function shown(doc: string, caret = doc.length): EditorView {
  const parent = document.body.appendChild(document.createElement('div'))
  const view = new EditorView({ parent, state: stateOf(doc, caret, [livePreview()]) })
  views.push(view)
  return view
}

/** The callouts of `doc` as the scan finds them, with the caret at its end. */
const typesIn = (doc: string): CalloutType[] => {
  const text = `${doc}\n\nend`
  const state = stateOf(text, text.length, [livePreview()])
  return scanAll(state).flatMap((item) => (item.type === 'callout' ? [item.callout] : []))
}

const lineOf = (view: EditorView, n: number): HTMLElement => {
  const line = view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')[n - 1]
  if (line === undefined) throw new Error(`no line ${String(n)}`)
  return line
}

describe('what is a callout (ISC-1624): the answers of GitHub’s renderer, 2026-12-25', () => {
  it.each([
    ['upper case', '> [!NOTE]\n> upper', 'note'],
    ['lower case', '> [!note]\n> lower', 'note'],
    ['a blank quote line after the marker', '> [!CAUTION]\n>\n> text', 'caution'],
    ['trailing spaces, and a quote in it', '> [!IMPORTANT]  \n> text\n> > nested', 'important'],
    ['a line with no mark after it', '> [!NOTE]\nlazy', 'note'],
    ['no space after the mark', '>[!NOTE]\n>x', 'note'],
    ['four spaces after the mark', '>    [!NOTE]\n> x', 'note'],
    ['a blank quote line before the marker', '>\n> [!NOTE]\n> x', 'note'],
    ['a list right after the marker', '> [!NOTE]\n> - item', 'note'],
    ['an indented quote', '   > [!NOTE]\n   > x', 'note'],
    ['a backslash at the end of the marker line', '> [!NOTE]\\\n> x', 'note'],
    ['a second marker in the body', '> [!NOTE]\n> [!TIP]\n> y', 'note'],
  ] as const)('draws one with %s', (_, doc, type) => {
    expect(typesIn(doc)).toEqual([type])
  })

  it.each([
    ['text after the marker', '> [!TIP] Custom title\n> text'],
    ['an unknown type', '> [!FOO]\n> text'],
    ['a marker alone', '> [!WARNING]'],
    ['only empty quote lines after the marker', '> [!NOTE]\n>'],
    ['only a comment after the marker', '> [!NOTE]\n> <!-- c -->'],
    ['a list item around it', '- item\n\n  > [!NOTE]\n  > text'],
    ['a quote around it', '> > [!NOTE]\n> > text'],
    ['a fold around it', '<details>\n<summary>s</summary>\n\n> [!NOTE]\n> x\n\n</details>'],
    ['a space inside the marker', '> [! NOTE]\n> x'],
    ['the marker as a heading', '> [!NOTE]\n> ---\n> x'],
    ['the marker after other text', '> x\n> [!NOTE]\n> y'],
    ['the marker in bold', '> **[!NOTE]**\n> y'],
  ])('draws a plain quote with %s', (_, doc) => {
    expect(typesIn(doc)).toEqual([])
  })

  it('finds the type of a callout from any line of it, with the marker out of the range read', () => {
    const doc = `> [!TIP]\n${'> text\n'.repeat(40)}\nend`
    const state = stateOf(doc, doc.length, [livePreview()])
    const from = state.doc.line(30).from
    const items = scanPreviewAt(state, from, state.doc.line(32).to)
    expect(items).toContain('30: cm-md-quote cm-md-callout cm-md-callout-tip')
  })
})

function scanPreviewAt(state: Parameters<typeof scanAll>[0], from: number, to: number): string[] {
  const all = scanAll(state).filter((item) => item.type === 'line')
  return lineClasses(
    state,
    all.filter((item) => item.from >= from && item.from <= to),
  )
}

describe('the marker line (ISC-1625, ISC-1627)', () => {
  it.each(TYPES)('draws the icon and the title of %s in its color', (type) => {
    const view = shown(`> [!${type.toUpperCase()}]\n> body\n\nend`)
    const title = lineOf(view, 1).querySelector<HTMLElement>('.cm-md-callout-title')
    expect(title?.textContent).toBe(CALLOUT_TITLES[type])
    expect(title?.querySelectorAll('svg')).toHaveLength(1)
    expect(lineOf(view, 1).textContent).toBe(CALLOUT_TITLES[type])
  })

  it('has a different icon for each type', () => {
    const icons = TYPES.map((type) => {
      const view = shown(`> [!${type}]\n> body\n\nend`)
      return lineOf(view, 1).querySelector('svg')?.innerHTML
    })
    expect(new Set(icons).size).toBe(5)
  })

  it('shows its source with the caret on it, marked in the callout’s color, and no other line’s', () => {
    const doc = '> [!NOTE]\n> body\n\nend'
    const view = shown(doc, 4)
    expect(lineOf(view, 1).textContent).toBe('> [!NOTE]')
    expect(lineOf(view, 1).querySelector('.cm-md-callout-marker')?.textContent).toBe('> [!NOTE]')
    expect(lineOf(view, 2).textContent).toBe('body')
  })

  it('stays drawn with the caret on a body line, which shows its own mark', () => {
    const doc = '> [!NOTE]\n> body\n\nend'
    const view = shown(doc, doc.indexOf('body') + 1)
    expect(lineOf(view, 1).textContent).toBe('Note')
    expect(lineOf(view, 2).textContent).toBe('> body')
  })

  it('is one step for the caret', () => {
    const doc = 'top\n\n> [!NOTE]\n> body\n\nend'
    const view = shown(doc)
    const line = view.state.doc.line(3)
    const stops: number[] = []
    for (const ranges of view.state.facet(EditorView.atomicRanges))
      ranges(view).between(line.from, line.to, (from, to) => {
        stops.push(from, to)
      })
    expect(Math.min(...stops)).toBe(line.from)
    expect(Math.max(...stops)).toBe(line.to)
  })
})

describe('the body (ISC-1626)', () => {
  it('has the callout’s classes on every line, a line with no mark included', () => {
    const state = stateOf('> [!TIP]\n> a\nlazy\n\nend', undefined, [livePreview()])
    expect(lineClasses(state, scanAll(state))).toEqual([
      '1: cm-md-quote cm-md-callout cm-md-callout-tip cm-md-callout-first',
      '2: cm-md-quote cm-md-callout cm-md-callout-tip',
      '3: cm-md-quote cm-md-callout cm-md-callout-tip cm-md-callout-last',
    ])
  })

  it('has its first and its last line where the callout starts and ends, not the part that is read (ISC-1679)', () => {
    const doc = `> [!TIP]\n${'> text\n'.repeat(40)}\nend`
    const state = stateOf(doc, doc.length, [livePreview()])
    const { from } = state.doc.line(10)
    const lines = scanPreview(state, [{ from, to: state.doc.line(12).to }])
    const ends = lineClasses(state, lines).filter((line) => /-(first|last)$/.test(line))
    expect(ends.filter((line) => !/^(1|41): /.test(line))).toEqual([])
  })

  it('hides its marks as a plain quote does', () => {
    const state = stateOf('> [!TIP]\n> a **b**\n\nend', undefined, [livePreview()])
    expect(rendered(state, scanAll(state))).toBe('[!TIP]\na b\n\nend')
  })

  it('keeps links and inline code styled', () => {
    const state = stateOf('> [!TIP]\n> [a](b.md) `c`\n\nend', undefined, [livePreview()])
    expect(markedText(state, scanAll(state))).toEqual(['cm-md-link: [a](b.md)', 'cm-md-code: `c`'])
  })
})

describe('the marker is no link (ISC-1630)', () => {
  it('is not styled as one, drawn or as source', () => {
    for (const caret of [4, 21]) {
      const state = stateOf('> [!NOTE]\n> body\n\nend', caret, [livePreview()])
      expect(markedText(state, scanAll(state)).filter((m) => m.startsWith('cm-md-link'))).toEqual(
        [],
      )
    }
  })

  it('leads nowhere', () => {
    const state = stateOf('> [!NOTE]\n> body\n\nend', undefined, [livePreview()])
    expect(linkAt(state, 5)).toBeNull()
  })

  it('leaves the marker of a plain quote as it was', () => {
    const state = stateOf('> [!FOO]\n> body\n\nend', undefined, [livePreview()])
    expect(markedText(state, scanAll(state))).toEqual(['cm-md-link: [!FOO]'])
  })
})

describe('a formula in a callout (ISC-1631)', () => {
  const doc = '> [!NOTE]\n> a\n> b\n>\n> $$\n> x\n> $$\n\nend'
  const formula = (view: EditorView): HTMLElement | null =>
    view.contentDOM.querySelector<HTMLElement>('.cm-md-math-block')

  it('ends the box when nothing of the callout follows it (ISC-1679)', () => {
    const view = shown(doc)
    expect(formula(view)?.className).toContain('cm-md-callout-last')
    view.dispatch({ changes: { from: doc.indexOf('\n\nend'), insert: '\n> more' } })
    expect(formula(view)?.className).not.toContain('cm-md-callout-last')
  })

  it('carries on the box of the callout', () => {
    const view = shown(doc)
    expect(formula(view)?.className).toContain('cm-md-callout-note')
  })

  it('follows a change of the type lines above it', () => {
    const view = shown(doc)
    view.dispatch({ changes: { from: 4, to: 8, insert: 'TIP' } })
    expect(formula(view)?.className).toContain('cm-md-callout-tip')
    expect(formula(view)?.className).not.toContain('cm-md-callout-note')
    view.dispatch({ changes: { from: 4, to: 7, insert: 'FOO' } })
    expect(formula(view)?.className).not.toContain('cm-md-callout')
  })
})
