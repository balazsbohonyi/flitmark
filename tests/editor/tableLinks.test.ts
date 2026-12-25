// @vitest-environment jsdom
/**
 * Issue #44 (ISC-1640 to ISC-1644): links and pictures in the cells of a Markdown table, and pictures
 * inside links. jsdom has no layout and loads no picture, so where things stand is the real window's.
 */
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { brokenLinks, CHECK_DELAY_MS, LinkStatus, linkStatus } from '@/editor/brokenLinks'
import { blockLinkElement, linkNavigation, type LinkHit } from '@/editor/links'
import {
  imageContext,
  imagesMoved,
  rememberImageSize,
  resetImageSizes,
  scanBlocks,
} from '@/editor/livePreview/blocks'
import { selectedImageOf } from '@/editor/livePreview/blocks/imageSelect'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { TableWidget } from '@/editor/livePreview/blocks/widgets'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
let hits: LinkHit[] = []
let folder = '/docs'
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  hits = []
  folder = '/docs'
  resetImageSizes()
  resetSettingsState()
})

function mount(doc: string, reading = false, status?: LinkStatus): EditorView {
  const view = mountPreview(doc, doc.length, [
    readingSlot(),
    linkNavigation((hit) => hits.push(hit)),
    imageContext.of({
      folder: () => folder,
      boundary: () => null,
      url: (path) => `asset://localhost${path}`,
    }),
    ...(status === undefined ? [] : [linkStatus.of(status), brokenLinks()]),
  ])
  views.push(view)
  if (reading) {
    const effect = readingEffect(view.state, true)
    if (effect !== null) view.dispatch({ effects: effect })
  }
  return view
}

/** Presses the element for `selector`. Returns whether the press was taken. */
function press(view: EditorView, selector: string, init: MouseEventInit = {}): boolean {
  const target = view.contentDOM.querySelector(selector)
  if (target === null) throw new Error(`nothing for ${selector}`)
  return !target.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init }),
  )
}

const table = (...cells: string[]): string =>
  `| a | b |\n|---|---|\n${cells.map((cell) => `| x | ${cell} |`).join('\n')}\n\n`

describe('links in a table (ISC-1640)', () => {
  const kinds: [string, string, string][] = [
    ['an inline link', '[go](a.md)', 'a.md'],
    ['a link in bold', '**[go](b.md#c)**', 'b.md#c'],
    ['a reference link', '[go][ref]', 'far.md'],
    ['a shortcut reference', '[ref]', 'far.md'],
    ['an address in brackets', '<https://example.com/x>', 'https://example.com/x'],
    ['a bare address', 'https://example.com/y', 'https://example.com/y'],
  ]
  it.each(kinds)('follows %s on Ctrl+click, and on a click in reading view', (_, cell, href) => {
    const doc = `top\n\n${table('plain', cell)}[ref]: far.md\n\nend`
    const live = mount(doc)
    const before = live.state.selection.main.head
    expect(press(live, '.cm-md-table .cm-md-link', { ctrlKey: true })).toBe(true)
    expect(hits.map((hit) => hit.href)).toEqual([href])
    expect(live.state.selection.main.head).toBe(before)
    hits = []
    const reading = mount(doc, true)
    press(reading, '.cm-md-table .cm-md-link')
    expect(hits.map((hit) => hit.href)).toEqual([href])
  })

  it('opens the source on a plain click in live preview, at the cell', () => {
    const doc = `top\n\n${table('[go](a.md)')}end`
    const view = mount(doc)
    press(view, '.cm-md-table .cm-md-link')
    expect(hits).toEqual([])
    expect(view.state.selection.main.head).toBe(doc.indexOf('[go]'))
    expect(view.contentDOM.querySelector('.cm-md-table')).toBeNull()
  })

  it('opens the source on Ctrl+click beside a link, and on a reference with no definition', () => {
    const doc = `top\n\n${table('[go][nowhere]')}end`
    const view = mount(doc)
    press(view, '.cm-md-table .cm-md-link', { ctrlKey: true })
    expect(hits).toEqual([])
    expect(view.contentDOM.querySelector('.cm-md-table')).toBeNull()
  })

  it('finds the link after text above the table moved it', () => {
    const view = mount(`top\n\n${table('[go](a.md)')}end`)
    view.dispatch({ changes: { from: 0, insert: 'more text\n\n' } })
    press(view, '.cm-md-table .cm-md-link', { ctrlKey: true })
    expect(hits.map((hit) => hit.href)).toEqual(['a.md'])
  })

  it('follows a link in a table that stands in a list', () => {
    const view = mount('- item\n\n  | a |\n  |---|\n  | [go](a.md) |\n\nend')
    press(view, '.cm-md-table .cm-md-link', { ctrlKey: true })
    expect(hits.map((hit) => hit.href)).toEqual(['a.md'])
  })
})

describe('missing files in a table (ISC-1641)', () => {
  const wait = (): Promise<void> => new Promise((done) => setTimeout(done, CHECK_DELAY_MS + 50))
  const broken = (view: EditorView): string[] =>
    [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-link-broken')].map(
      (link) => `${link.textContent}: ${link.dataset.hint ?? ''}`,
    )

  it('marks the link to one, with no pointer over it, and takes the mark off again', async () => {
    let missing = true
    let now = 0
    const status = new LinkStatus(
      (hrefs) => Promise.resolve(hrefs.map((href) => missing && href === 'gone.md')),
      () => now,
    )
    const doc = `top\n\n${table('[here](a.md)', '[lost](gone.md)', '[web](https://e.com)')}end`
    const view = mount(doc, false, status)
    expect(broken(view)).toEqual([])
    await wait()
    expect(broken(view)).toEqual(['lost: Missing file'])
    const over = (text: string): boolean =>
      blockLinkElement(
        [...view.contentDOM.querySelectorAll('[data-link]')].find((e) => e.textContent === text) ??
          null,
      )
    expect([over('here'), over('lost'), over('web')]).toEqual([true, false, true])
    // A table drawn when the answer is known has the mark at once.
    view.dispatch({
      changes: { from: doc.indexOf('| x'), to: doc.indexOf('| x') + 3, insert: '| y' },
    })
    expect(broken(view)).toEqual(['lost: Missing file'])
    missing = false
    now = 60_000
    view.dispatch({ changes: { from: 0, insert: 'a' } })
    await wait()
    expect(broken(view)).toEqual([])
  })
})

describe('pictures in links (ISC-1642)', () => {
  const doc = 'top\n\nSee [![Build](badge.png)](go.md) and ![plain](p.png) here.\n\nend'

  it('follows on Ctrl+click and selects on a plain click', () => {
    const view = mount(doc)
    press(view, '.cm-md-image', { ctrlKey: true })
    expect(hits.map((hit) => hit.href)).toEqual(['go.md'])
    expect(selectedImageOf(view.state)).toBeNull()
    press(view, '.cm-md-image')
    expect(hits).toHaveLength(1)
    expect(selectedImageOf(view.state)?.from).toBe(doc.indexOf('![Build]'))
  })

  it('follows on a plain click in reading view', () => {
    const view = mount(doc, true)
    press(view, '.cm-md-image')
    expect(hits.map((hit) => hit.href)).toEqual(['go.md'])
  })

  it('selects a picture in no link, with Ctrl held too', () => {
    const view = mount('top\n\nSee ![plain](p.png) here.\n\nend')
    press(view, '.cm-md-image', { ctrlKey: true })
    expect(hits).toEqual([])
    expect(selectedImageOf(view.state)).not.toBeNull()
  })

  it('follows a linked picture in a table cell', () => {
    const view = mount(`top\n\n${table('[![Build](badge.png)](go.md)')}end`)
    press(view, '.cm-md-table .cm-md-image-frame', { ctrlKey: true })
    expect(hits.map((hit) => hit.href)).toEqual(['go.md'])
  })
})

describe('line breaks in table cells (ISC-1680)', () => {
  const cellOf = (view: EditorView): string =>
    view.contentDOM.querySelector('.cm-md-table tbody td:nth-child(2)')?.innerHTML ?? ''

  it('breaks the line at every form of <br>, in both views, also inside bold', () => {
    const doc = `top\n\n${table('one<br>two<BR/>**three<br />four**')}end`
    const drawn = 'one<br>two<br><strong>three<br>four</strong>'
    expect(cellOf(mount(doc))).toBe(drawn)
    expect(cellOf(mount(doc, true))).toBe(drawn)
  })

  it('leaves a closing tag and a tag in code as text', () => {
    const view = mount(`top\n\n${table('a</br>b `<br>`')}end`)
    expect(cellOf(view)).toBe('a&lt;/br&gt;b <code>&lt;br&gt;</code>')
  })

  it('counts the lines in the height it is guessed to have', () => {
    const height = (cell: string): number => {
      const { state } = mount(`${table(cell)}end`)
      const [item] = scanBlocks(state, [{ from: 0, to: state.doc.length }])
      if (item?.kind !== 'table') throw new Error('no table')
      return new TableWidget(item).estimatedHeight
    }
    expect(height('a<br>b<br>c') - height('a')).toBe(52)
  })

  it('follows the HTML setting', () => {
    const view = mount(`top\n\n${table('one<br>two')}end`)
    applySettingsText('{"editor": {"html": false}}')
    expect(cellOf(view)).toBe('one&lt;br&gt;two')
    applySettingsText('{}')
    expect(cellOf(view)).toBe('one<br>two')
  })
})

describe('pictures in table cells (ISC-1643, ISC-1644)', () => {
  const sources = (view: EditorView): string[] =>
    [...view.contentDOM.querySelectorAll<HTMLImageElement>('.cm-md-table img')].map(
      (img) => img.getAttribute('src') ?? '',
    )

  it('draws a Markdown picture and a tag, with the size the tag asks for', () => {
    rememberImageSize('asset://localhost/docs/a.png', 300, 150)
    const view = mount(`top\n\n${table('![one](a.png "hint")', '<img src="a.png" width="60">')}end`)
    expect(sources(view)).toEqual(['asset://localhost/docs/a.png', 'asset://localhost/docs/a.png'])
    const frames = [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-image-frame')]
    // On the picture, which a column may shrink, and not on its frame, which it may not.
    expect(frames.map((frame) => frame.style.width)).toEqual(['', ''])
    expect(frames.map((frame) => frame.querySelector('img')?.style.width)).toEqual([
      '300px',
      '60px',
    ])
    expect(frames[0]?.dataset.hint).toBe('hint')
  })

  it('leaves another tag, and a picture with no address of its own, as text', () => {
    const view = mount(`top\n\n${table('a<b>c</b>', '![alt][none]')}end`)
    expect(sources(view)).toEqual([])
    expect(view.contentDOM.querySelector('.cm-md-table')?.textContent).toContain('a<b>c</b>')
    expect(view.contentDOM.querySelector('.cm-md-table')?.textContent).toContain('alt')
  })

  it('loads from the new folder after the document moved', () => {
    const view = mount(`top\n\n${table('![one](a.png)')}end`)
    folder = '/moved'
    view.dispatch({ effects: imagesMoved.of(null) })
    expect(sources(view)).toEqual(['asset://localhost/moved/a.png'])
  })

  it('never loads an address a picture in the text may not', () => {
    const refused = [
      'http://example.com/a.png',
      'file:///C:/a.png',
      'file://host.invalid/share/a.png',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      '//host.invalid/share/a.png',
      '<\\\\host.invalid\\share\\a.png>',
      '/etc/passwd',
      'C:/Windows/a.png',
      '../a.png',
      '%2e%2e/a.png',
      '%5C%5Chost.invalid%5Cshare%5Ca.png',
      'nul',
      'https://user:pw@example.com/a.png',
    ]
    const cells = refused.flatMap((address) => [
      `![no](${address})`,
      `[![no](${address})](a.md)`,
      `<img src="${address.replace(/^<|>$/g, '')}">`,
    ])
    const view = mount(`top\n\n${table(...cells)}end`)
    expect(view.contentDOM.querySelectorAll('.cm-md-table tbody tr')).toHaveLength(cells.length)
    expect(sources(view)).toEqual([])
    expect(view.contentDOM.innerHTML).not.toMatch(/\ssrc=|\shref=|url\(/)
    expect(view.contentDOM.querySelectorAll('.cm-md-image-failed')).toHaveLength(cells.length)
  })
})
