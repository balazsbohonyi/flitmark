// @vitest-environment jsdom
/** Footnotes as they are drawn (issue #48: ISC-1666 to ISC-1670, ISC-1672). What the parser reads is in footnoteParse.test.ts. */
import { history, undo } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { createState } from '@/editor/create'
import { footnoteAt, footnoteField } from '@/editor/footnotes'
import { linkNavigation, type LinkHit } from '@/editor/links'
import { imageContext } from '@/editor/livePreview/blocks'
import { hiddenFor, scanPreview } from '@/editor/livePreview'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { syntaxTree } from '@codemirror/language'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
let hits: LinkHit[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  hits = []
})

function mount(doc: string, reading = false, caret = doc.length): EditorView {
  const view = mountPreview(doc, caret, [
    history(),
    readingSlot(),
    linkNavigation((hit) => hits.push(hit)),
    imageContext.of({
      folder: () => '/docs',
      boundary: () => null,
      url: (path) => `asset://localhost${path}`,
    }),
  ])
  views.push(view)
  const effect = reading ? readingEffect(view.state, true) : null
  if (effect !== null) view.dispatch({ effects: effect })
  return view
}

const numbers = (view: EditorView): HTMLElement[] => [
  ...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-footnote'),
]
const shown = (view: EditorView): string =>
  numbers(view)
    .map((element) => element.textContent)
    .join(' ')
const replace = (view: EditorView, old: string, now: string): void => {
  const from = view.state.doc.toString().indexOf(old)
  view.dispatch({ changes: { from, to: from + old.length, insert: now } })
}
const hintOf = (element: HTMLElement | undefined): string | undefined => {
  element?.dispatchEvent(new Event('pointerover', { bubbles: true }))
  return element?.dataset.hint
}
const END = '\n\nend'

describe('numbers (ISC-1666)', () => {
  // Each text went through GitHub's renderer on 2026-12-25, which gives the same numbers.
  it.each<[string, string, string]>([
    ['by first use', `A[^b] B[^a] C[^b]\n\n[^a]: Aa\n[^b]: Bb`, '[1] [2] [1] 2. 1.'],
    ['whatever the case of the label', `x[^Ab]\n\n[^aB]: Aa`, '[1] 1.'],
    [
      'a use in a definition where it stands',
      `[^a]: Aa with[^b]\n\n[^b]: Bb\n\n[^c]: Cc\n\nx[^c] y[^a]`,
      '3. [1] 1. 2. [2] [3]',
    ],
    ['a use in a definition nothing uses', `[^a]: Aa with[^b]\n\n[^b]: Bb`, '[1] 1.'],
    ['in a table', `| a[^a] |\n|---|\n| b[^b] |\n\n[^b]: Bb\n[^a]: Aa`, '[1] [2] 2. 1.'],
    [
      'in lists, quotes and headings',
      `# T[^c]\n\n- i[^a]\n\n> q[^c]\n\n[^a]: A\n[^c]: C`,
      '[1] [2] [1] 2. 1.',
    ],
    [
      'a definition in a list and in a quote',
      `x[^a][^b]\n\n- [^a]: A\n\n> [^b]: B`,
      '[1] [2] 1. 2.',
    ],
  ])('%s', (_name, doc, expected) => {
    expect(shown(mount(doc + END))).toBe(expected)
    // Reading view has the definitions in a list at the end (footnoteList.test.ts).
    const sorted = (text: string): string[] => text.split(' ').sort()
    expect(sorted(shown(mount(doc + END, true)))).toEqual(sorted(expected))
  })

  it('count again when a first use is added above, in a table that no edit touched too', () => {
    const doc = `top\n\n| a[^a] |\n|---|\n| b[^b] |\n\n[^a]: Aa\n[^b]: Bb\n[^c]: Cc${END}`
    const view = mount(doc)
    expect(shown(view)).toBe('[1] [2] 1. 2.')
    replace(view, 'top', 'top[^c]')
    expect(shown(view)).toBe('[1] [2] [3] 2. 3. 1.')
    undo(view)
    expect(shown(view)).toBe('[1] [2] 1. 2.')
    replace(view, '[^b]: Bb', 'gone')
    expect(shown(view)).toBe('[1] 1.')
    expect(view.contentDOM.querySelector('.cm-md-table')?.textContent).toContain('b[^b]')
    undo(view)
    expect(shown(view)).toBe('[1] [2] 1. 2.')
  })
})

describe('what stays as typed (ISC-1667)', () => {
  it.each([false, true])('a use of nothing is plain text, reading view %s', (reading) => {
    const view = mount(`x[^zz] y\n\n| a[^zz] |\n|---|\n${END}`, reading)
    expect(numbers(view)).toEqual([])
    expect(view.contentDOM.querySelector('.cm-md-link')).toBeNull()
    expect(view.contentDOM.textContent).toContain('x[^zz] y')
    expect(view.contentDOM.querySelector('.cm-md-table')?.textContent).toContain('a[^zz]')
  })

  it('a definition with no use, and the second of a label', () => {
    const view = mount(`x[^a]\n\n[^a]: First\n\n[^a]: Second\n\n[^z]: Zz${END}`)
    expect(shown(view)).toBe('[1] 1.')
    expect(view.contentDOM.textContent).toContain('[^a]: Second')
    expect(view.contentDOM.textContent).toContain('[^z]: Zz')
  })
})

describe('the caret (ISC-1668)', () => {
  const doc = `x[^a] y\n\n[^a]: Aa${END}`
  it.each([
    ['before a reference', 1, '1.'],
    ['after a reference', 5, '1.'],
    ['away from it', 6, '[1] 1.'],
    ['at the start of a definition', 9, '[1]'],
    ['after its colon', 14, '[1]'],
    ['in its text', 15, '[1] 1.'],
  ])('%s', (_name, caret, expected) => {
    expect(shown(mount(doc, false, caret))).toBe(expected)
  })

  it('steps over a number at once', () => {
    const state = createState(doc, [], { preview: true })
    const steps: string[] = []
    hiddenFor(scanPreview(state, [{ from: 0, to: 6 }])).between(0, 6, (from, to) => {
      steps.push(`${String(from)}-${String(to)}`)
    })
    expect(steps).toEqual(['1-5'])
  })
})

describe('the hint (ISC-1669)', () => {
  it('says what the definition says, on every reference and on no definition', () => {
    const view = mount(
      `x[^a]\n\n| t[^a] |\n|---|\n\n[^a]: One *it* [link](a.md).\n\n    Two \`code\`.\n\nAfter`,
    )
    const [first, cell, label] = numbers(view)
    expect(hintOf(first)).toBe('One it link. Two code.')
    expect(hintOf(cell)).toBe('One it link. Two code.')
    expect(hintOf(label)).toBeUndefined()
    replace(view, 'One', 'Changed')
    expect(hintOf(numbers(view)[0])).toBe('Changed it link. Two code.')
    expect(hintOf(numbers(view)[1])).toBe('Changed it link. Two code.')
  })

  it('is cut when it is long', () => {
    const hint = hintOf(numbers(mount(`x[^a]\n\n[^a]: ${'word '.repeat(200)}${END}`))[0]) ?? ''
    expect(hint).toHaveLength(300)
    expect(hint.endsWith('word…')).toBe(true)
  })
})

describe('following (ISC-1670)', () => {
  const doc = `x[^a][^b]\n\n| t[^b] |\n|---|\n\n[^a]: Aa\n[^b]:  Bb${END}`
  const press = (element: HTMLElement | undefined, type: string, init: MouseEventInit): void => {
    element?.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }),
    )
  }
  const textAt = (hit: LinkHit | undefined): string =>
    doc.slice(hit?.place ?? 0).split('\n')[0] ?? ''

  it.each([
    ['live preview', false],
    ['reading view', true],
  ])(
    'goes to the text of its own definition, and from there to the first use, in %s',
    (_n, reading) => {
      const view = mount(doc, reading)
      for (const element of numbers(view)) {
        const inTable = element.closest('.cm-md-table') !== null
        if (reading) press(element, inTable ? 'mousedown' : 'click', {})
        else press(element, 'mousedown', { ctrlKey: true })
      }
      expect(hits.map(textAt)).toEqual(['Aa', 'Bb', 'Bb', '[^a][^b]', '[^b]'])
    },
  )

  it('does not follow a plain press in live preview', () => {
    const view = mount(doc)
    const [first] = numbers(view)
    press(first, 'click', {})
    expect(hits).toEqual([])
  })
})

describe('blocks in a definition (ISC-1665)', () => {
  it('are drawn as before', () => {
    const view = mount(
      `x[^a]\n\n[^a]: One ![p](p.png)\n\n    ![q](q.png)\n\n    | t |\n    |---|\n    | c |\n\n    - item\n${END}`,
    )
    const sources = [...view.contentDOM.querySelectorAll('.cm-md-image img')].map((img) =>
      img.getAttribute('src'),
    )
    expect(sources).toEqual(['asset://localhost/docs/p.png', 'asset://localhost/docs/q.png'])
    expect(view.contentDOM.querySelector('.cm-md-table td')?.textContent).toBe('c')
  })

  it('keep the number when they start on its line', () => {
    const view = mount(`x[^a] y[^b]\n\n[^a]: ![p](p.png)\n\n[^b]: $$x$$${END}`)
    expect(shown(view)).toBe('[1] [2] 1. 2.')
  })

  it('are in the small text of a footnote on every line, and one without a number is not (ISC-1681)', () => {
    const doc = `x[^a]\n\n[^a]: One\ntwo\n\n    three\n\n[^z]: unused${END}`
    const view = mount(doc)
    const small = [...view.contentDOM.querySelectorAll('.cm-line')].map((line) =>
      line.classList.contains('cm-md-footnote-line'),
    )
    expect(small).toEqual([false, false, true, true, true, true, false, false, false, false])
  })
})

describe('the index (ISC-1672)', () => {
  it('is not read for a document with no footnote', () => {
    const view = mount(`x [a][b]\n\n[b]: c.md${END}`)
    expect(view.state.field(footnoteField).sites).toBeNull()
  })

  it('kept through random edits equals one read anew', () => {
    let seed = 7
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    const pieces = [
      '[^a]',
      '[^b]',
      '\n[^a]: x',
      '\n[^c]: y',
      '\n',
      '\n\n',
      '```\n',
      '> ',
      ' w ',
      '[^c]',
    ]
    let state = createState('x[^a] y[^b]\n\n[^a]: One\n[^b]: Two\n\nend', [], { preview: true })
    /** Every label in the text with what it is. */
    const read = (of: typeof state): string[] => {
      const found: string[] = []
      syntaxTree(of).iterate({
        enter(node) {
          if (!node.name.startsWith('Footnote')) return
          const { number, leadsTo } = footnoteAt(of, node.node) ?? {}
          found.push(`${node.name} ${String(node.from)}: ${String(number)} to ${String(leadsTo)}`)
        },
      })
      return found
    }
    read(state)
    for (let step = 0; step < 400; step++) {
      const from = random(state.doc.length + 1)
      const to = Math.min(state.doc.length, from + (random(3) === 0 ? random(9) : 0))
      const insert = random(4) === 0 ? '' : (pieces[random(pieces.length)] ?? '')
      state = state.update({ changes: { from, to, insert } }).state
      const fresh = createState(state.doc.toString(), [], { preview: true })
      if (
        syntaxTree(state).length < state.doc.length ||
        syntaxTree(fresh).length < fresh.doc.length
      )
        continue
      expect(read(state), `step ${String(step)}`).toEqual(read(fresh))
    }
  })
})
