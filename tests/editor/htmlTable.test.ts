// @vitest-environment jsdom
/**
 * HTML tables drawn in an HTML block (issue #45: ISC-1646 to ISC-1650). jsdom has no layout: widths
 * on the screen and what the minimap paints are checked in the real app.
 */
import { readFileSync } from 'node:fs'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { htmlSetting } from '@/editor/html'
import { linkFollower } from '@/editor/links'
import { imageContext, scanBlocks } from '@/editor/livePreview/blocks'
import { HtmlBlockWidget } from '@/editor/livePreview/blocks/htmlBlock'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import { resetSettings } from '@/lib/settings'
import { blockStateOf, mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
const reset = (): void => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  resetSettings()
  resetSettingsState()
}
beforeEach(reset)
afterEach(reset)

const context = imageContext.of({
  folder: () => '/notes/docs',
  boundary: () => null,
  url: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
})
const follow = vi.fn()

function mount(html: string, reading = false): EditorView {
  const view = mountPreview(`intro\n\n${html}\n\nend`, 0, [
    context,
    linkFollower.of(follow),
    readingSlot(),
  ])
  const effect = reading ? readingEffect(view.state, true) : null
  if (effect !== null) view.dispatch({ effects: effect })
  views.push(view)
  return view
}

const tables = (view: EditorView): HTMLTableElement[] => [
  ...view.contentDOM.querySelectorAll<HTMLTableElement>('table.cm-md-html-table'),
]
function draw(html: string): HTMLTableElement {
  const table = tables(mount(html))[0]
  if (table === undefined) throw new Error('no table drawn')
  return table
}
const cells = (table: HTMLTableElement): HTMLTableCellElement[] => [
  ...table.querySelectorAll<HTMLTableCellElement>('th, td'),
]
/** Each cell's text with the edges it lies on: `t l tl tr bl br`. */
const edges = (table: HTMLTableElement): Record<string, string> =>
  Object.fromEntries(
    cells(table).map((cell) => [
      cell.textContent,
      [...cell.classList]
        .map((name) => name.replace('cm-md-cell-', ''))
        .map((name) => (name === 'top' ? 't' : name === 'left' ? 'l' : name))
        .join(' '),
    ]),
  )

const PLAIN = `<table>
  <thead>
    <tr><th>A</th><th>B</th></tr>
  </thead>
  <tbody>
    <tr><td>1</td><td>2</td></tr>
    <tr><td>3</td><td>4</td></tr>
  </tbody>
</table>`

describe('an HTML table is drawn (ISC-1646)', () => {
  it.each([false, true])('with its rows and header cells, reading view %s', (reading) => {
    const view = mount(PLAIN, reading)
    const table = tables(view)[0]
    expect(table?.classList.contains('cm-md-table')).toBe(true)
    expect([...(table?.rows ?? [])].map((row) => [...row.cells].map((c) => c.localName))).toEqual([
      ['th', 'th'],
      ['td', 'td'],
      ['td', 'td'],
    ])
    expect(table?.textContent).toBe('AB1234')
    expect(table?.closest('.cm-md-table-wrap')).not.toBeNull()
  })

  it('gives the lines and round corners of the outside to the cells that lie there', () => {
    expect(edges(draw(PLAIN))).toEqual({
      A: 't l tl',
      B: 't tr',
      1: 'l',
      2: '',
      3: 'l bl',
      4: 'br',
    })
  })

  it('finds the outside of a table with merged cells', () => {
    const table = draw(`<table>
<tr><th colspan="2">wide</th><th>x</th></tr>
<tr><td rowspan="2">tall</td><td>a</td><td rowspan="0">rest</td></tr>
<tr><td>b</td></tr>
</table>`)
    expect(cells(table).map((c) => [c.textContent, c.colSpan, c.rowSpan])).toEqual([
      ['wide', 2, 1],
      ['x', 1, 1],
      ['tall', 1, 2],
      ['a', 1, 1],
      ['rest', 1, 0],
      ['b', 1, 1],
    ])
    expect(edges(table)).toEqual({
      wide: 't l tl',
      x: 't tr',
      tall: 'l bl',
      a: '',
      rest: 'br',
      b: '',
    })
  })

  it('ends a rowspan at the last row, and draws a foot written first at the bottom', () => {
    const table = draw(`<table>
<tfoot><tr><td>foot</td></tr></tfoot>
<tbody><tr><td rowspan="9">body</td></tr></tbody>
</table>`)
    expect(edges(table)).toEqual({ body: 't l tl tr', foot: 'l bl br' })
    expect(table.lastElementChild?.localName).toBe('tfoot')
  })

  it('draws a caption, and reads closing tags left out as a browser does', () => {
    const table = draw('<table><caption>Themes</caption><tr><td>a<td>b<tr><td>c<td>d</table>')
    expect(table.caption?.textContent).toBe('Themes')
    expect([...table.rows].map((row) => row.textContent)).toEqual(['ab', 'cd'])
  })

  it('reads the alignment of the cell, else of its row, else of the block around the table', () => {
    const table = draw(`<div align="center"><table>
<tr align="right"><td align="left">a</td><td>b</td></tr>
<tr valign="bottom"><td>c</td><td valign="middle">d</td></tr>
</table></div>`)
    expect(cells(table).map((c) => [c.style.textAlign, c.style.verticalAlign])).toEqual([
      ['left', ''],
      ['right', ''],
      ['center', 'bottom'],
      ['center', 'middle'],
    ])
    expect([table.style.marginLeft, table.style.marginRight]).toEqual(['auto', 'auto'])
  })

  it('places a table by its own align, which says nothing about its cells', () => {
    const table = draw('<table align="right"><tr><td>a</td></tr></table>')
    expect([table.style.marginLeft, table.style.marginRight]).toEqual(['auto', ''])
    expect(cells(table)[0]?.style.textAlign).toBe('')
  })

  it('reads widths in pixels and percent and nowrap, and no other width', () => {
    const table = draw(
      '<table width="100%"><tr><td width="120">a</td><td width="30%" nowrap>b</td><td width="9em">c</td><td width="140%">d</td></tr></table>',
    )
    expect(table.style.width).toBe('100%')
    expect(cells(table).map((c) => [c.style.width, c.style.whiteSpace])).toEqual([
      ['120px', ''],
      ['30%', 'nowrap'],
      ['', ''],
      ['', ''],
    ])
  })

  it('draws a table in a cell, in a list item and in a fold', () => {
    const nested = tables(
      mount('<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table>'),
    )
    expect(nested).toHaveLength(2)
    expect(nested[1]?.closest('.cm-md-table-wrap')).toBe(nested[0]?.parentElement)
    expect(tables(mount('- item\n\n  <table>\n  <tr><td>x</td></tr>\n  </table>'))).toHaveLength(1)
    expect(
      tables(
        mount(
          '<details open>\n<summary>T</summary>\n<table><tr><td>x</td></tr></table>\n</details>',
        ),
      ),
    ).toHaveLength(1)
  })
})

const LINKED =
  '<table><tr><td><a href="big.png"><img src="a.png" alt="A" width="300"></a></td><td><a href="https://example.com/x">site</a></td></tr></table>'

describe('links and pictures in its cells (ISC-1647)', () => {
  const press = (target: Element | null, init: MouseEventInit = {}): void => {
    target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init }))
  }
  beforeEach(() => {
    follow.mockClear()
  })

  it('follows a text link and a linked picture on Ctrl+click, and opens the source on a click', () => {
    const view = mount(LINKED)
    const [table] = tables(view)
    press(table?.querySelector('img') ?? null, { ctrlKey: true })
    press(table?.querySelector('td:last-child .cm-md-link') ?? null, { ctrlKey: true })
    expect(follow.mock.calls.map(([link]) => (link as { href: string }).href)).toEqual([
      'big.png',
      'https://example.com/x',
    ])
    press(table?.querySelector('td') ?? null)
    expect(view.state.selection.main.head).toBe(view.state.doc.toString().indexOf('<table'))
    expect(tables(view)).toHaveLength(0)
  })

  it('follows on a plain click in reading view, and never opens the source there', () => {
    const view = mount(LINKED, true)
    press(tables(view)[0]?.querySelector('img') ?? null)
    expect(follow).toHaveBeenCalledTimes(1)
    press(tables(view)[0]?.querySelector('td') ?? null)
    expect(tables(view)).toHaveLength(1)
  })

  it('counts a row by its tallest picture, not every picture under the other', () => {
    const height = (html: string): number => {
      const state = blockStateOf(html, 0, [htmlSetting, context])
      const item = scanBlocks(state, [{ from: 0, to: html.length }])[0]
      if (item?.kind !== 'html') throw new Error('no block')
      return new HtmlBlockWidget(item).estimatedHeight
    }
    const cell = '<td><img src="a.png" height="200"></td>'
    const one = height(`x\n\n<table><tr>${cell}</tr></table>`)
    expect(height(`x\n\n<table><tr>${cell}${cell}</tr></table>`)).toBe(one)
    expect(height(`x\n\n<table><tr>${cell}</tr><tr>${cell}</tr></table>`)).toBe(one + 217)
  })
})

describe('what stays source (ISC-1648)', () => {
  it.each([
    ['a blank line inside', '<table>\n<tr><td>a</td></tr>\n\n<tr><td>b</td></tr>\n\n</table>'],
    ['a list in a cell', '<table><tr><td><ul><li>a</li></ul></td></tr></table>'],
    ['a quote in a cell', '<table><tr><td><blockquote>a</blockquote></td></tr></table>'],
    ['a code block in a cell', '<table><tr><td><pre>a</pre></td></tr></table>'],
    ['nothing in its cells', '<table><tr><td></td></tr></table>'],
  ])('%s', (_name, html) => {
    const view = mount(html)
    expect(view.contentDOM.querySelector('.cm-md-html-block')).toBeNull()
    expect(view.contentDOM.textContent).toContain('<table>')
  })

  it('every table with editor.html off, and back with it on', async () => {
    const view = mount(PLAIN)
    applySettingsText('{"editor": {"html": false}}')
    await Promise.resolve()
    expect(tables(view)).toHaveLength(0)
    applySettingsText('{}')
    await Promise.resolve()
    expect(tables(view)).toHaveLength(1)
  })
})

describe("Flitmark's own README (ISC-1650)", () => {
  it('draws the picture table, with a link on each picture', () => {
    const text = readFileSync('README.md', 'utf8').replace(/\r\n/g, '\n')
    const host = mount('x')
    const state = blockStateOf(text, text.length, [htmlSetting, context])
    const drawn = scanBlocks(state, [{ from: 0, to: text.length }]).flatMap((item) =>
      item.kind === 'html' && item.source.includes('<table') ? [item] : [],
    )
    expect(drawn).toHaveLength(1)
    const [item] = drawn
    if (item === undefined) return
    const dom = new HtmlBlockWidget(item).toDOM(host)
    expect(dom.querySelectorAll('td [data-href] img')).toHaveLength(6)
  })
})
