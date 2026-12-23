// @vitest-environment jsdom
/**
 * Folds whose body holds blank lines (issue #34: ISC-1606 to ISC-1617). To the parser the opening and
 * the closing tag of such a fold are two HTML blocks with Markdown between them. The expected results
 * are what GitHub's renderer gives for the same text (`gh api markdown`, 2026-12-23).
 */
import { undo } from '@codemirror/commands'
import { forceParsing, syntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import { resetSettings } from '@/lib/settings'
import { closedFolds, foldsOf, foldScans } from '@/editor/livePreview/folds/field'
import { foldHeights } from '@/editor/minimapBlocks'
import { shownOutline, stackAt, buildOutline } from '@/editor/stickyOutline'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
beforeEach(() => {
  resetSettings()
  resetSettingsState()
})
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  resetSettings()
  resetSettingsState()
})

function mount(doc: string, caret: number = doc.length): EditorView {
  const view = mountPreview(doc, caret, [readingSlot()])
  views.push(view)
  // A busy machine can leave the first parse short of the end.
  forceParsing(view, doc.length, 5000)
  return view
}
const text = (view: EditorView): string => view.contentDOM.textContent
const titles = (view: EditorView): string[] =>
  Array.from(view.contentDOM.querySelectorAll('.cm-md-fold summary')).map((s) => s.textContent)
/** Presses the title of the `at`th drawn fold as a browser would: down, up, click. */
function press(view: EditorView, at = 0): void {
  const title = view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-fold summary')[at]
  if (title === undefined) throw new Error('no title')
  title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}
/** Each fold as what it holds from its opening tag to its end, and whether it is open. */
const folds = (view: EditorView): [string, boolean][] =>
  foldsOf(view.state).map((fold) => [
    view.state.sliceDoc(fold.from, fold.to).replace(/\s+/g, ' '),
    fold.open,
  ])

const FOLD = '<details>\n<summary>Title</summary>\n\n- one\n- two\n\nBody **bold**.\n\n</details>'
const DOC = `above\n\n${FOLD}\n\nend`

describe('tags pair as they do on GitHub (ISC-1606)', () => {
  it('pairs tags with blank lines between them', () => {
    expect(folds(mount(DOC))).toEqual([[FOLD.replace(/\s+/g, ' '), false]])
  })

  it('pairs a fold in a fold with its own end', () => {
    const doc =
      '<details>\n<summary>A</summary>\n\none\n\n<details open>\n<summary>B</summary>\n\ntwo\n\n</details>\n\nthree\n\n</details>\n\nend'
    const found = folds(mount(doc))
    expect(found).toHaveLength(2)
    expect(found[0]?.[0]).toMatch(/^<details> <summary>A.*three <\/details>$/)
    expect(found[1]).toEqual(['<details open> <summary>B</summary> two </details>', true])
  })

  it('takes a closing tag that is part of a list item, or ends a paragraph', () => {
    for (const body of [
      '- a\n\n  </details>',
      '- a\n\t</details>',
      'text</details>',
      'text\n</details>',
    ])
      expect(folds(mount(`<details>\n<summary>T</summary>\n\n${body}\n\nend`)), body).toEqual([
        [`<details> <summary>T</summary> ${body}`.replace(/\s+/g, ' '), false],
      ])
  })

  it('runs to the end of what holds it when there is no closing tag', () => {
    const open = '<details>\n<summary>T</summary>\n\nbody\n\n## Next\n\nmore'
    expect(folds(mount(open, 0))).toEqual([[open.replace(/\s+/g, ' '), false]])
    const item = '- a\n\n  <details>\n  <summary>T</summary>\n\n  body\n\n- b\n\nend'
    expect(folds(mount(item))).toEqual([['<details> <summary>T</summary> body', false]])
  })

  it('leaves alone a stray closing tag, a tag in a comment and a tag in code', () => {
    for (const doc of [
      'a\n\n</details>\n\nend',
      '<!-- <details> -->\n\nx\n\nend',
      '```\n<details>\n\n</details>\n```\n\nend',
      '`<details>`\n\nend',
    ])
      expect(folds(mount(doc)), doc).toEqual([])
  })

  it('ends one fold and starts the next in one block of lines', () => {
    const doc =
      '<details>\n<summary>A</summary>\n\none\n\n</details>\n<details>\n<summary>B</summary>\n\ntwo\n\n</details>\n\nend'
    const view = mount(doc)
    expect(titles(view)).toEqual(['A', 'B'])
    press(view)
    expect(text(view)).toContain('one')
    expect(text(view)).not.toContain('two')
    expect(text(view)).not.toContain('details>')
  })
})

describe('the title row (ISC-1607)', () => {
  it('draws the summary with its inline tags, and Markdown in it as text', () => {
    const view = mount(
      '<details><summary>T <b>bold</b> `code` **md**</summary>\n\nbody\n\n</details>\n\nend',
    )
    expect(titles(view)).toEqual(['T bold `code` **md**'])
    expect(view.contentDOM.querySelector('.cm-md-fold summary .cm-md-strong')).not.toBeNull()
  })

  it('is "Details" when there is no summary', () => {
    expect(titles(mount('<details>\n\nbody\n\n</details>\n\nend'))).toEqual(['Details'])
  })

  it('keeps lines right under the summary as text and draws the Markdown after a blank line', () => {
    const view = mount(
      '<details open>\n<summary>T</summary>\n- one\n\t- two\n\n\n- three\n\t- four\n</details>\n\nend',
    )
    const raw = view.contentDOM.querySelector('.cm-md-fold details')?.textContent ?? ''
    expect(raw.replace(/\s+/g, ' ').trim()).toBe('T - one - two')
    expect(text(view)).toContain('three')
    expect(view.contentDOM.querySelector('.cm-md-fold details')?.textContent).not.toContain('three')
    expect(text(view)).not.toContain('details>')
  })
})

describe('closed hides the body and open draws it (ISC-1608)', () => {
  it('starts closed, opens and closes on a press, and never changes the text', () => {
    const view = mount(DOC)
    expect(text(view)).not.toContain('Body')
    expect(text(view)).toContain('end')
    press(view)
    expect(text(view)).toContain('Body bold.')
    expect(text(view)).not.toContain('details>')
    press(view)
    expect(text(view)).not.toContain('Body')
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('hides a table and a diagram of its body', () => {
    const view = mount(
      '<details>\n<summary>T</summary>\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n</details>\n\nend',
    )
    expect(view.contentDOM.querySelector('table')).toBeNull()
    press(view)
    expect(view.contentDOM.querySelector('table')).not.toBeNull()
  })

  it('hides an open fold inside a closed one, which is still open after', () => {
    const view = mount(
      '<details>\n<summary>A</summary>\n\n<details open>\n<summary>B</summary>\n\ntwo\n\n</details>\n\n</details>\n\nend',
    )
    expect(titles(view)).toEqual(['A'])
    press(view)
    expect(titles(view)).toEqual(['A', 'B'])
    expect(text(view)).toContain('two')
  })

  it('moves the caret out of the body as it closes', () => {
    const view = mount(DOC)
    press(view)
    view.dispatch({ selection: { anchor: DOC.indexOf('Body') } })
    press(view)
    expect(text(view)).not.toContain('Body')
    expect(view.state.selection.main.head).toBe(DOC.indexOf('</details>') + 11)
  })
})

describe('a fold keeps its state (ISC-1609)', () => {
  it('stays open while text before, in and after it is edited', () => {
    const view = mount(DOC)
    press(view)
    for (const at of [0, DOC.indexOf('Body') + 1, view.state.doc.length + 2])
      view.dispatch({ changes: { from: Math.min(at, view.state.doc.length), insert: 'x' } })
    expect(foldsOf(view.state)[0]?.open).toBe(true)
  })

  it('stays closed while the text around it is edited', () => {
    const view = mount(DOC)
    view.dispatch({ changes: { from: 0, insert: 'more\n\n' } })
    expect(foldsOf(view.state)[0]?.open).toBe(false)
  })

  it('opens a fold that is being typed, so the text under it does not vanish', () => {
    const view = mount('above\n\n\n\nbelow\n\nend')
    view.dispatch({ changes: { from: 7, insert: '<details>' } })
    expect(foldsOf(view.state)[0]?.open).toBe(true)
    expect(text(view)).toContain('below')
  })
})

describe('source at the caret (ISC-1610)', () => {
  it('shows the opening lines and still hides a closed body', () => {
    const view = mount(DOC, DOC.indexOf('<summary>'))
    expect(text(view)).toContain('<summary>Title</summary>')
    expect(text(view)).not.toContain('Body')
    view.contentDOM
      .querySelector('.cm-md-fold-more')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(text(view)).toContain('Body bold.')
  })

  it('shows the closing tag for a caret on it, and nothing for one in the body', () => {
    const view = mount(DOC)
    press(view)
    view.dispatch({ selection: { anchor: DOC.indexOf('Body') } })
    expect(text(view)).not.toContain('details>')
    view.dispatch({ selection: { anchor: DOC.indexOf('</details>') } })
    expect(text(view)).toContain('</details>')
    expect(titles(view)).toEqual(['Title'])
  })
})

describe('a selection that lands in a closed fold opens it (ISC-1611)', () => {
  it('in live preview and in reading view, with the folds around it', () => {
    const doc =
      '<details>\n<summary>A</summary>\n\n<details>\n<summary>B</summary>\n\ntarget\n\n</details>\n\n</details>\n\nend'
    for (const reading of [false, true]) {
      const view = mount(doc)
      const effect = readingEffect(view.state, reading)
      if (effect !== null) view.dispatch({ effects: effect })
      const at = doc.indexOf('target')
      view.dispatch({ selection: EditorSelection.single(at, at + 6) })
      expect(text(view), String(reading)).toContain('target')
    }
  })

  it('does not open for a selection over the whole of it', () => {
    const view = mount(DOC)
    view.dispatch({ selection: { anchor: 0, head: DOC.length } })
    expect(foldsOf(view.state)[0]?.open).toBe(false)
  })

  it('opens before an edit of its hidden end can go unseen', () => {
    const view = mount(DOC)
    const end = DOC.indexOf('</details>') + 10
    view.dispatch({ selection: { anchor: end } })
    view.dispatch({ changes: { from: end - 1, to: end }, userEvent: 'delete.backward' })
    expect(text(view)).toContain('Body bold.')
    undo(view)
    expect(view.state.doc.toString()).toBe(DOC)
  })
})

describe('a parse that has not read the whole fold yet (ISC-1609, ISC-1611)', () => {
  // The first parse reads about 3000 characters, and stops in the body of the fold.
  const line = 'words of the body here.\n\n'
  const part = (indent: string): string =>
    `${indent}<details>\n${indent}<summary>T</summary>\n\n${(indent + line).repeat(400)}${indent}</details>\n\n`
  const cases = { plain: part(''), list: `- item\n\n${part('  ')}` }

  for (const [name, fold] of Object.entries(cases)) {
    const doc = `above\n\n${fold}end`
    const slow = (caret: number): EditorView => {
      const view = mountPreview(doc, caret, [readingSlot()])
      views.push(view)
      expect(syntaxTree(view.state).length).toBeLessThan(doc.length)
      return view
    }

    it(`leaves it closed for a caret below it (${name})`, () => {
      const view = slow(doc.length)
      forceParsing(view, doc.length, 5000)
      expect(foldsOf(view.state).map((found) => found.open)).toEqual([false])
    })

    it(`opens it for a caret in the part read later (${name})`, () => {
      const view = slow(doc.lastIndexOf('words'))
      forceParsing(view, doc.length, 5000)
      expect(foldsOf(view.state).map((found) => found.open)).toEqual([true])
    })
  }
})

describe('a vertical step enters the line of a closing tag (ISC-1612)', () => {
  it('from the line before it and the line after it', () => {
    const view = mount(DOC)
    press(view)
    const close = DOC.indexOf('</details>')
    // Where CodeMirror puts such a step: past the line, which has no text to land on.
    for (const [from, to] of [
      [close - 1, close + 11],
      [close + 11, close - 1],
    ] as const) {
      view.dispatch({ selection: { anchor: from } })
      view.dispatch({ selection: { anchor: to }, userEvent: 'select' })
      const line = view.state.doc.lineAt(view.state.selection.main.head)
      expect(line.text).toBe('</details>')
      expect(text(view)).toContain('</details>')
    }
  })
})

describe('folds in a list item and a div (ISC-1613)', () => {
  it('leaves a fold in a quote as source, with its body', () => {
    const view = mount('> <details>\n> <summary>T</summary>\n>\n> body\n>\n> </details>\n\nend')
    expect(titles(view)).toEqual([])
    expect(text(view)).toContain('body')
  })

  it('are drawn there', () => {
    for (const doc of [
      '- item\n\n  <details>\n  <summary>T</summary>\n\n  body\n\n  </details>\n\nend',
      '<div>\n\n<details>\n<summary>T</summary>\n\nbody\n\n</details>\n\n</div>\n\nend',
      '<div>\n<details>\n<summary>T</summary>\n\nbody\n\n</details>\n</div>\n\nend',
    ]) {
      const view = mount(doc)
      expect(titles(view), doc).toEqual(['T'])
      expect(text(view), doc).not.toContain('body')
      press(view)
      expect(text(view), doc).toContain('body')
      expect(text(view), doc).not.toContain('details>')
    }
  })
})

describe('what cannot be drawn stays source and shows its body (ISC-1614)', () => {
  it('a summary split over blocks', () => {
    const view = mount('<details>\n<summary>\n\nHead\n\n</summary>\n\nbody\n\n</details>\n\nend')
    expect(titles(view)).toEqual([])
    expect(text(view)).toContain('<details>')
    expect(text(view)).toContain('body')
  })

  it('only the lines under the title when those hold a table', () => {
    const view = mount(
      '<details open>\n<summary>T</summary>\n<table><tr><td>x</td></tr></table>\n\nbody\n\n</details>\n\nend',
    )
    expect(titles(view)).toEqual(['T'])
    expect(text(view)).toContain('<table>')
  })

  it('everything with editor.html off, and back with it on', async () => {
    const view = mount(DOC)
    applySettingsText('{"editor": {"html": false}}')
    await Promise.resolve()
    expect(foldsOf(view.state)).toEqual([])
    expect(text(view)).toContain('Body')
    applySettingsText('{"editor": {"html": true}}')
    await Promise.resolve()
    expect(titles(view)).toEqual(['Title'])
  })

  it('keeps hostile HTML of a title out of the page', () => {
    const view = mount(
      '<details open ontoggle="x()">\n<summary onclick="x()"><img src="javascript:x()" onerror="x()">T<script>x()</script></summary>\n\nb\n\n</details>\n\nend',
    )
    const html = view.contentDOM.querySelector('.cm-md-fold')?.outerHTML ?? ''
    expect(html).toContain('T')
    expect(html).not.toMatch(/ontoggle|onclick|onerror|javascript|script/)
  })
})

describe('the minimap and the sticky headings follow a closed fold (ISC-1615, ISC-1616)', () => {
  it('gives the lines of a closed fold the height of its title', () => {
    const view = mount(DOC)
    const [height] = foldHeights(view.state)
    expect(height).toMatchObject({ first: 3, last: 11 })
    expect(height?.height).toBeLessThan(60)
    press(view)
    expect(foldHeights(view.state)).toEqual([])
  })

  it('does not stick a heading that is hidden', () => {
    const doc = '# Top\n\n<details>\n<summary>T</summary>\n\n## Hidden\n\nbody\n\n</details>\n\nend'
    const view = mount(doc)
    const outline = buildOutline(view.state.doc, [
      { level: 1, line: 1 },
      { level: 2, line: 6 },
    ])
    const at = (o: typeof outline): number[] =>
      stackAt(o, 1000, 20, (pos) => ({ top: view.state.doc.lineAt(pos).number * 20, height: 20 }))
    expect(at(shownOutline(outline, closedFolds(view.state)))).toHaveLength(1)
    press(view)
    expect(at(shownOutline(outline, closedFolds(view.state)))).toHaveLength(2)
  })
})

describe('an edit reads only what is near it (ISC-1617)', () => {
  it('in a long document with many folds', () => {
    const doc = `${`${FOLD}\n\npara\n\n`.repeat(300)}end`
    const view = mount(doc)
    expect(foldsOf(view.state)).toHaveLength(300)
    view.dispatch({ changes: { from: view.state.doc.length, insert: 'x' } })
    const read = foldScans(view.state).reduce((sum, span) => sum + span.to - span.from, 0)
    expect(read).toBeLessThan(1000)
    expect(foldsOf(view.state)).toHaveLength(300)
  })

  it('finds the same folds after any edit as a fresh read does', () => {
    const pieces = [
      '<details>\n',
      '</details>\n',
      '\n\n',
      '```\n',
      '- a\n',
      '> q\n',
      '<summary>s</summary>\n',
      'x ',
      '  ',
    ]
    let seed = 7
    const random = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return Math.floor((seed / 2147483648) * n)
    }
    const view = mount(`${DOC}\n\n${DOC}`)
    for (let n = 0; n < 400; n++) {
      const length = view.state.doc.length
      const from = random(length + 1)
      const to = random(3) === 0 ? Math.min(length, from + random(25)) : from
      view.dispatch({ changes: { from, to, insert: pieces[random(pieces.length)] ?? '' } })
      const fresh = mountPreview(view.state.doc.toString(), 0)
      forceParsing(view, view.state.doc.length, 5000)
      forceParsing(fresh, view.state.doc.length, 5000)
      const spans = (v: EditorView): unknown => foldsOf(v.state).map((f) => [f.from, f.to])
      expect(spans(view), JSON.stringify(view.state.doc.toString())).toEqual(spans(fresh))
      fresh.destroy()
      if (length > 1500) view.dispatch({ changes: { from: 0, to: length - 200 } })
    }
  })
})
