// @vitest-environment jsdom
/** The footnotes of reading view, in a list at the end of the page (issue #48: ISC-1682 to ISC-1686). */
import { forceParsing } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { EMPTY_FIND, findEffect, findSupport } from '@/editor/find'
import { refreshHtml } from '@/editor/html'
import { linkNavigation, type LinkHit } from '@/editor/links'
import { imageContext } from '@/editor/livePreview/blocks'
import { footnotesHidden, listField } from '@/editor/livePreview/footnoteList'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { syncAnnotation } from '@/editor/sync'
import { resetSettings, settings } from '@/lib/settings'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
let hits: LinkHit[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  hits = []
  resetSettings()
})

function mount(doc: string, reading = true): EditorView {
  const view = mountPreview(doc, 0, [
    readingSlot(),
    findSupport(),
    linkNavigation((hit) => hits.push(hit)),
    imageContext.of({
      folder: () => '/docs',
      boundary: () => null,
      url: (path) => `asset://localhost${path}`,
    }),
  ])
  views.push(view)
  if (reading) read(view, true)
  return view
}
function read(view: EditorView, wanted: boolean): void {
  const effect = readingEffect(view.state, wanted)
  if (effect !== null) view.dispatch({ effects: effect })
}
const boxOf = (view: EditorView): HTMLElement | null => view.dom.querySelector('.cm-md-footnotes')
const listOf = (view: EditorView): EditorView => {
  const editor = boxOf(view)?.querySelector<HTMLElement>('.cm-editor')
  const list = editor ? EditorView.findFromDOM(editor) : null
  if (list === null) throw new Error('no list')
  return list
}
/** The lines of the list as they are drawn. */
const listed = (view: EditorView): string[] =>
  [...listOf(view).contentDOM.children].map((line) => line.textContent)
/** The lines of the page itself, without the list. */
const page = (view: EditorView): string[] =>
  [...view.contentDOM.children]
    .filter((element) => element.classList.contains('cm-line'))
    .map((line) => line.textContent)
/** An edit made in another tab of the document. */
const edit = (view: EditorView, old: string, now: string): void => {
  const from = view.state.doc.toString().indexOf(old)
  if (from < 0) throw new Error(`no ${old}`)
  view.dispatch({
    changes: { from, to: from + old.length, insert: now },
    annotations: syncAnnotation.of(true),
  })
}

describe('the list (ISC-1682)', () => {
  it('has the definitions in the order of their numbers, and the page has them no more', () => {
    const view = mount('A[^x] B[^y]\n\n[^y]: Yy\n[^x]: Xx **b**\n\nafter\n\n[^z]: C[^x]\n')
    expect(listed(view)).toEqual(['1. Xx b', '2. Yy'])
    expect(page(view)).toEqual(['A[1] B[2]', '', 'after', '', '[^z]: C[1]', ''])
    expect(boxOf(view)?.querySelector('.cm-md-footnotes-rule')).not.toBeNull()
  })

  it.each([
    ['last with a line end', 'x[^a]\n\n[^a]: Aa\n', ['x[1]']],
    ['last with none', 'x[^a]\n\n[^a]: Aa', ['x[1]']],
    ['first', '[^a]: Aa\n\nx[^a]', ['x[1]']],
    ['between paragraphs', 'x[^a]\n\n[^a]: Aa\n\ny', ['x[1]', '', 'y']],
    ['with no blank line after', 'x[^a]\n\n[^a]: Aa\n# H', ['x[1]', '', 'H']],
    ['on their own', '[^a]: Aa[^b]\n\n[^b]: Bb[^a]', []],
  ])('leaves no gap for one that stands %s', (_name, doc, expected) => {
    expect(page(mount(doc))).toEqual(expected)
  })

  it('is only in reading view, and only with a footnote that has a number', () => {
    const view = mount('x[^a]\n\n[^a]: Aa\n\nend', false)
    expect(boxOf(view)).toBeNull()
    expect(page(view)).toEqual(['x[1]', '', '1. Aa', '', 'end'])
    read(view, true)
    expect(listed(view)).toEqual(['1. Aa'])
    read(view, false)
    expect(boxOf(view)).toBeNull()
    expect(page(view)).toEqual(['x[1]', '', '1. Aa', '', 'end'])
    expect(boxOf(mount('x\n\n[^a]: unused'))).toBeNull()
  })

  it('has a definition of a quote and of a list item without their marks', () => {
    const view = mount(
      'x[^q][^l]\n\n> [^q]: One\n>\n>     Two\n\n- [^l]: Item\n\n      More\n\nend',
    )
    expect(listed(view)).toEqual(['1. One', '', '    Two', '2. Item', '', '    More'])
    expect(page(view)).toEqual(['x[1][2]', '', 'end'])
  })
})

describe('what is in a footnote (ISC-1683)', () => {
  it('is drawn as in the text', () => {
    const body = [
      'One **b** <kbd>K</kbd> `a|b` [link](a.md) [ref][r]',
      'lazy',
      '',
      '    - item',
      '        - nested',
      '',
      '    | t |',
      '    |---|',
      '    | c<br>d |',
      '',
      '    ```js',
      '    const a = 1',
      '    ```',
      '',
      '    ![p](p.png)',
      '',
      '    $$',
      '    x',
      '    $$',
      '',
      '    > quote',
    ].join('\n')
    const doc = `[^a]: ${body}\n\n# H\n\nx[^a]\n\n[r]: far.md\n`
    const live = mount(doc, false)
    const html = (from: Element, count: number): string[] =>
      [...from.children]
        .slice(0, count)
        .map((element) => element.outerHTML.replace(/ (id|style)="[^"]*"/g, ''))
    const list = listOf(mount(doc)).contentDOM
    const count = list.children.length
    expect(count).toBeGreaterThan(12)
    // The caret of live preview is at the start, in the label, so the first line is compared apart.
    live.dispatch({ selection: { anchor: doc.indexOf('# H') + 3 } })
    expect(html(list, count)).toEqual(html(live.contentDOM, count))
  })
})

describe('the list follows the document (ISC-1684)', () => {
  const doc = 'x[^a] y[^b]\n\n[^a]: Aa\n[^b]: Bb [r]\n\nend\n\n[r]: one.md\n'

  it('takes an edit of a definition, a new order, a new one and one that goes', () => {
    const view = mount(doc)
    const editor = listOf(view)
    edit(view, 'Aa', 'Aa changed')
    expect(listed(view)).toEqual(['1. Aa changed', '2. Bb r'])
    edit(view, 'x[^a]', 'z[^b] x[^a]')
    expect(listed(view)).toEqual(['1. Bb r', '2. Aa changed'])
    edit(view, 'end', 'end[^c]\n\n[^c]: Cc')
    expect(listed(view)).toEqual(['1. Bb r', '2. Aa changed', '3. Cc'])
    edit(view, '[^a]: Aa changed\n', '[^a]: Aa changed\n\n    More\n')
    expect(listed(view)).toEqual(['1. Bb r', '2. Aa changed', '', '    More', '3. Cc'])
    edit(view, '\n[^b]: Bb', '\n[^c]: other')
    expect(listed(view)).toEqual(['1. Aa changed', '', '    More', '2. other r'])
    // It is the same editor all along, so nothing flickers.
    expect(listOf(view)).toBe(editor)
  })

  it('draws the same text anew when a number or a definition it uses changes', () => {
    const view = mount(
      'x[^a]\n\n| t[^b] |\n|---|\n\n[^a]: Aa[^b] ![p][r]\n[^b]: Bb\n\n[r]: one.png\n',
    )
    const picture = (): string | null | undefined =>
      listOf(view).contentDOM.querySelector('.cm-md-image img')?.getAttribute('src')
    expect(listed(view)[0]).toBe('1. Aa[2] ')
    expect(picture()).toBe('asset://localhost/docs/one.png')
    edit(view, 'one.png', 'two.png')
    expect(picture()).toBe('asset://localhost/docs/two.png')
    edit(view, 'x[^a]', 'x[^b][^a]')
    expect(listed(view)).toEqual(['1. Bb', '2. Aa[1] '])
  })

  it('only moves with a key typed in a paragraph, also while the parser is not at the end', () => {
    const note = (n: number): string => `Text[^${String(n)}] goes on.\n\n[^${String(n)}]: Note\n\n`
    const text = Array.from({ length: 4000 }, (_, n) => note(n)).join('')
    const view = mount(text)
    forceParsing(view, text.length / 2, 5000)
    expect(view.state.field(listField).whole).toBe(false)
    const { widget, entries } = view.state.field(listField)
    edit(view, 'Text[^1000] goes', 'Text[^1000] still goes')
    const now = view.state.field(listField)
    expect(now.widget).toBe(widget)
    expect(now.entries).toHaveLength(entries.length)
    expect(now.entries[1000]?.from).toBe((entries[1000]?.from ?? 0) + 6)
  })

  it('draws HTML as the page does, with the setting off, on and off again', async () => {
    const text = 'x[^a]\n\n[^a]: A <kbd>K</kbd>\n\n    | t |\n    |---|\n    | b<br>c |\n'
    const drawn = (view: EditorView): boolean[] => {
      const { contentDOM } = listOf(view)
      return [contentDOM.textContent.includes('<kbd>'), contentDOM.querySelector('td br') === null]
    }
    settings.editor.html = false
    const view = mount(text)
    expect(drawn(view)).toEqual([true, true])
    settings.editor.html = true
    refreshHtml()
    await Promise.resolve()
    expect(drawn(view)).toEqual([false, false])
    settings.editor.html = false
    refreshHtml()
    await Promise.resolve()
    expect(drawn(view)).toEqual([true, true])
  })

  it('is after random edits what it is when made anew', () => {
    let seed = 11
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
      '    ',
      '```\n',
      '> ',
      '- ',
      ' w ',
      '[^c]',
    ]
    const view = mount('x[^a] y[^b]\n\n[^a]: One\n[^b]: Two\n\nend')
    for (let round = 0; round < 100; round++) {
      const { length } = view.state.doc
      const from = random(length + 1)
      const to = random(2) === 0 ? from : Math.min(length, from + random(8))
      view.dispatch({
        changes: { from, to, insert: pieces[random(pieces.length)] ?? '' },
        annotations: syncAnnotation.of(true),
      })
      const now = mount(view.state.doc.toString())
      expect(footnotesHidden(view.state)).toEqual(footnotesHidden(now.state))
      expect(boxOf(view) === null).toBe(boxOf(now) === null)
      if (boxOf(now) !== null) expect(listed(view)).toEqual(listed(now))
      now.destroy()
    }
  }, 60_000)
})

describe('following from and to the list (ISC-1685)', () => {
  const click = (element: Element | null | undefined): void => {
    element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
  }

  it('goes from a number to its first use, also one that is in a footnote', () => {
    const doc = '> [^b]: Bb\n\nx[^a]\n\n[^a]: Aa[^b]\n'
    const view = mount(doc)
    const numbers = [...listOf(view).contentDOM.querySelectorAll('.cm-md-footnote')]
    expect(numbers.map((element) => element.textContent)).toEqual(['1.', '[2]', '2.'])
    for (const number of numbers) click(number)
    expect(hits.map((hit) => hit.place)).toEqual([
      doc.indexOf('[^a]\n'),
      doc.indexOf('Bb'),
      doc.lastIndexOf('[^b]'),
    ])
  })

  it('says what the other footnote says when its number is hovered there', () => {
    const view = mount('x[^a]\n\n[^a]: Aa[^b]\n[^b]: Bb *it*\n')
    const number = listOf(view).contentDOM.querySelector<HTMLElement>('.cm-md-footnote-use')
    number?.dispatchEvent(new Event('pointerover', { bubbles: true }))
    expect(number?.dataset.hint).toBe('Bb it')
  })
})

describe('search in the list (ISC-1686)', () => {
  it('marks the matches, and the one the page is on', () => {
    const doc = 'word x[^b] y[^a]\n\n[^a]: one word\n[^b]: word two\n'
    const view = mount(doc)
    const marks = (selector: string): number =>
      listOf(view).contentDOM.querySelectorAll(selector).length
    view.dispatch({ effects: findEffect({ ...EMPTY_FIND, search: 'word' }) })
    expect(marks('.cm-md-find')).toBe(2)
    expect(marks('.cm-md-find-active')).toBe(0)
    const at = doc.indexOf('word two')
    view.dispatch({ selection: { anchor: at, head: at + 4 } })
    expect(marks('.cm-md-find-active')).toBe(1)
    expect(listOf(view).contentDOM.children[0]?.querySelector('.cm-md-find-active')).not.toBeNull()
    view.dispatch({ effects: findEffect(EMPTY_FIND) })
    expect(marks('.cm-md-find')).toBe(0)
  })
})
