// @vitest-environment jsdom
/**
 * A standalone `<svg>` drawn as a picture (Phase 9.3, T84: ISC-1471 to ISC-1480). The text is read as
 * data first, then the scan, then a mounted view. What a browser does with the picture (no script, no
 * request) is ISC-1474's, in a real one; here nothing of the SVG may be in the page at all.
 */
import { readFileSync } from 'node:fs'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { htmlSetting } from '@/editor/html'
import { blocksOf, imageContext, scanBlocks } from '@/editor/livePreview/blocks'
import { MAX_SVG, readSvg, resetSvgs, type SvgBox } from '@/editor/livePreview/blocks/svgModel'
import { SvgBlockWidget } from '@/editor/livePreview/blocks/svgBlock'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import { resetSettings } from '@/lib/settings'
import { blockStateOf, drawn, mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
beforeEach(() => {
  resetSettings()
  resetSettingsState()
  resetSvgs()
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  resetSettings()
  resetSettingsState()
})

function mount(doc: string, caret: number = doc.length, extensions: Extension = []): EditorView {
  const view = mountPreview(doc, caret, extensions)
  views.push(view)
  return view
}

const ONE_LINE =
  '<svg width="100%" viewBox="0 0 1000 500"><text x="0" y="40" fill="#333333">Title</text> <g><path d="M0 0L5 5"></path></g></svg>'
const LINES = `<svg width="200" height="100" viewBox="0 0 200 100">
  <text x="1" y="9">Label</text>
</svg>`
/** The shape drawing programs save: the opening tag over lines, then a title, a style and a comment. */
const INKSCAPE = `<svg
   width="40mm"
   viewBox="0 0 40 20"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   inkscape:version="1.3">
  <title>Two  boxes</title>
  <style>
  .a { fill: red }
  </style>
  <!-- made by hand -->
    <rect class="a" width="9" height="9"/>
</svg>`

const around = (svg: string): string => `Before.\n\n${svg}\n\nAfter.`
const kinds = (doc: string, caret = doc.length): string[] => drawn(blockStateOf(doc, caret))
const file = (source: string): string =>
  decodeURIComponent((readSvg(source)?.src ?? '').replace(/^[^,]*,/, ''))

describe('only an SVG that stands alone is drawn (ISC-1471)', () => {
  it.each([
    ['on one line', ONE_LINE],
    ['over lines', LINES],
    ['as a drawing program saves it', INKSCAPE],
    ['in capitals', ONE_LINE.replace(/svg/g, 'SVG')],
  ])('draws one %s over its whole lines', (_name, svg) => {
    expect(kinds(around(svg))).toEqual([`svg 9-${String(9 + svg.length)}`])
  })

  it('draws two with a blank line between as two', () => {
    expect(kinds(around(`${ONE_LINE}\n\n${LINES}`))).toHaveLength(2)
  })

  it.each([
    ['in a sentence', `See ${ONE_LINE} here.`],
    ['at the start of a sentence', `${ONE_LINE} shows it.`],
    ['under a line of text', `Text\n${ONE_LINE}`],
    ['in a <div>', `<div>\n${LINES}\n</div>`],
    ['in a list item', `- one\n\n  ${ONE_LINE}`],
    ['after a list marker', `- ${ONE_LINE}`],
    ['in a quote', `> ${ONE_LINE}`],
    ['twice with no blank line between', `${ONE_LINE}\n${ONE_LINE}`],
    ['as code', `\`${ONE_LINE}\``],
    ['in a fence', `\`\`\`html\n${ONE_LINE}\n\`\`\``],
  ])('draws no SVG %s', (_name, text) => {
    expect(kinds(around(text)).filter((block) => block.startsWith('svg'))).toEqual([])
  })

  it('is found from any of the blocks the parser cuts it into', () => {
    const doc = around(INKSCAPE)
    const state = blockStateOf(doc, doc.length)
    const at = doc.indexOf('.a {')
    expect(scanBlocks(state, [{ from: at, to: at }])).toMatchObject([
      { kind: 'svg', from: 9, to: 9 + INKSCAPE.length },
    ])
  })
})

const HOSTILE = `<svg viewBox="0 0 10 10" id="app" class="evil" onload="window.hit=1" style="position:fixed;inset:0"><script>window.hit=1</script><style>body{display:none}</style><a href="https://evil.example"><text>go</text></a><image href="https://evil.example/a.png"/><foreignObject><p>html</p></foreignObject></svg>`

describe('nothing of the SVG is in the page but an address (ISC-1472)', () => {
  it('holds one <img> and no element, style, id or handler of the file', () => {
    const view = mount(around(HOSTILE))
    const block = view.contentDOM.querySelector('.cm-md-svg-block')
    expect([...(block?.querySelectorAll('*') ?? [])].map((e) => e.localName)).toEqual([
      'div',
      'img',
    ])
    const img = block?.querySelector('img')
    expect(img?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/)
    const allowed = new Set(['alt', 'decoding', 'draggable', 'src', 'style'])
    expect(img?.getAttributeNames().filter((name) => !allowed.has(name))).toEqual([])
    expect(document.querySelector('svg, script, #app, .evil, foreignObject, [onload]')).toBeNull()
    expect((window as { hit?: number }).hit).toBeUndefined()
  })

  it('takes the alt text from aria-label or the title, as plain text', () => {
    expect(readSvg(INKSCAPE)?.alt).toBe('Two boxes')
    expect(readSvg('<svg aria-label="A &lt;b&gt;"><title>T</title></svg>')?.alt).toBe('A <b>')
    expect(readSvg(ONE_LINE)?.alt).toBe('SVG image')
  })

  it('writes a file of its own: with the namespace, and without names a file cannot have', () => {
    expect(file(ONE_LINE)).toContain('xmlns="http://www.w3.org/2000/svg"')
    const odd = '<svg width="5" height="5"><rect @click="x" v:y="1" :z="2" width="5"/></svg>'
    expect(file(odd)).toContain('<rect width="5"')
    expect(file(odd)).not.toMatch(/click|v:y|:z/)
  })
})

describe('the content policy (ISC-1473)', () => {
  it('allows data: for images and for nothing else', () => {
    const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as {
      app: { security: { csp: string; devCsp: string } }
    }
    for (const policy of [conf.app.security.csp, conf.app.security.devCsp]) {
      const open = policy.split(';').filter((part) => part.includes('data:'))
      expect(open.map((part) => part.trim().split(' ')[0])).toEqual(['img-src'])
      expect(policy).not.toContain('blob:')
    }
  })

  it('still loads no data: address written in a document', () => {
    const address = readSvg(ONE_LINE)?.src ?? ''
    const context = imageContext.of({ folder: () => '/n', boundary: () => null, url: (p) => p })
    const doc = `![a](${address})\n\n<img src="${address}">\n\n<div><img src="${address}"></div>\n\nx`
    const view = mount(doc, doc.length, [context])
    expect(blocksOf(view.state)).toHaveLength(3)
    expect(view.contentDOM.querySelector('img')).toBeNull()
  })
})

describe('the size it states (ISC-1475)', () => {
  const box = (attributes: string): SvgBox | undefined =>
    readSvg(`<svg ${attributes}><g/></svg>`)?.box
  const px = (value: number): SvgBox['width'] => ({ unit: 'px', value })

  it.each([
    ['width="100%" viewBox="0 0 1000 500"', { width: { unit: '%', value: 100 }, ratio: 2 }],
    ['width="50%" viewBox="0 0 10 10"', { width: { unit: '%', value: 50 }, ratio: 1 }],
    ['width="200" height="100"', { width: px(200), ratio: 2 }],
    ['width="200px" viewBox="0 0 10 20"', { width: px(200), ratio: 0.5 }],
    ['height="50" viewBox="0 0 20 10"', { width: px(100), ratio: 2 }],
    ['width="1in" height="1in"', { width: px(96), ratio: 1 }],
    ['viewBox="0 0 640 480"', { width: px(640), ratio: 4 / 3 }],
    ['viewBox="0,0,640,480" height="100%"', { width: px(640), ratio: 4 / 3 }],
    ['', { width: px(300), ratio: 2 }],
    ['viewBox="0 0 0 x"', { width: px(300), ratio: 2 }],
    ['style="width:100%;max-width:400px" viewBox="0 0 10 5"', { maxWidth: 400, ratio: 2 }],
    ['width="100%" height="80"', { width: { unit: '%', value: 100 }, height: 80 }],
  ])('%s', (attributes, expected) => {
    expect(box(attributes)).toMatchObject(expected)
  })

  it('draws nothing for an SVG that is not meant to be seen', () => {
    expect(box('width="0" height="0"')).toBeUndefined()
    expect(box('style="display:none" viewBox="0 0 1 1"')).toBeUndefined()
  })

  it('gives the root a viewBox when it has none, so a narrower picture is smaller and not cut', () => {
    expect(file('<svg width="200" height="100"><g/></svg>')).toContain('viewBox="0 0 200 100"')
  })

  it('holds its box before it loads, no wider than the column', () => {
    const view = mount(around(LINES))
    const card = view.contentDOM.querySelector<HTMLElement>('.cm-md-svg-card')
    expect(card?.style.width).toBe('200px')
    expect(card?.style.maxWidth).toBe('100%')
  })

  it('guesses the height the column gives it, and anew for another column', () => {
    const [block] = blocksOf(mount(around(ONE_LINE)).state)
    const widget = block?.widget as SvgBlockWidget
    expect(widget.inColumn(600).estimatedHeight).toBe(300 + 28)
    expect(widget.inColumn(600).eq(widget.inColumn(600))).toBe(true)
    expect(widget.inColumn(600).eq(widget.inColumn(400))).toBe(false)
  })
})

describe('the fixture note (ISC-1482)', () => {
  it('has five SVGs that are drawn, and the rest stay source', () => {
    const text = readFileSync('tests/fixtures/svg-gallery.md', 'utf8').replace(/\r\n/g, '\n')
    const items = kinds(text).map((block) => block.split(' ')[0])
    expect(items).toEqual(['svg', 'svg', 'svg', 'svg', 'svg', 'html'])
  })
})

describe('the caret, a press and reading view (ISC-1477)', () => {
  it('shows the source while a selection touches it, and the picture after', () => {
    const doc = around(ONE_LINE)
    const view = mount(doc)
    expect(drawn(view.state)).toHaveLength(1)
    for (const at of [9, 40, 9 + ONE_LINE.length]) {
      view.dispatch({ selection: { anchor: at } })
      expect(drawn(view.state)).toEqual([])
      view.dispatch({ selection: { anchor: 0 } })
      expect(drawn(view.state)).toHaveLength(1)
    }
  })

  it('takes a step of the caret into it from above and from below', () => {
    const doc = around(LINES)
    const view = mount(doc, 8)
    view.dispatch({ selection: { anchor: doc.length - 7 }, userEvent: 'select' })
    expect(view.state.selection.main.head).toBe(9)
    view.dispatch({ selection: { anchor: doc.length - 7 } })
    view.dispatch({ selection: { anchor: 8 }, userEvent: 'select' })
    expect(view.state.selection.main.head).toBe(9 + LINES.length)
  })

  it('puts the caret at its start on a press', () => {
    const view = mount(around(ONE_LINE))
    const img = view.contentDOM.querySelector('.cm-md-svg-block img')
    img?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(view.state.selection.main.head).toBe(9)
    expect(drawn(view.state)).toEqual([])
  })

  it('is always drawn in reading view, where a press moves nothing', () => {
    const view = mount(around(ONE_LINE), 20, [readingSlot()])
    const reading = readingEffect(view.state, true)
    if (reading === null) throw new Error('no reading view')
    view.dispatch({ effects: reading })
    expect(drawn(view.state)).toHaveLength(1)
    const img = view.contentDOM.querySelector('.cm-md-svg-block img')
    img?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(view.state.selection.main.head).toBe(20)
  })
})

describe('what cannot be drawn whole stays source (ISC-1478)', () => {
  it.each([
    ['not closed', LINES.replace('</svg>', '')],
    ['split by a blank line', LINES.replace('\n  <text', '\n\n  <text')],
    ['with text after it', `${LINES}\nmore text`],
    ['with HTML that breaks out of it', '<svg viewBox="0 0 1 1">\n<div>out</div>\n</svg>'],
    ['too long', `<svg viewBox="0 0 1 1"><desc>${'x'.repeat(MAX_SVG)}</desc></svg>`],
    ['with half a character', '<svg viewBox="0 0 1 1"><text>\ud800</text></svg>'],
  ])('%s', (_name, svg) => {
    const doc = around(svg)
    expect(kinds(doc)).toEqual([])
    if (svg.length < 1000) expect(mount(doc).contentDOM.textContent).toContain(svg.split('\n')[0])
  })

  it('is drawn once the missing end is typed, and source again once it is taken out', () => {
    const open = INKSCAPE.replace('</svg>', '</svg')
    const view = mount(`Before.\n\n${open}\n\nAfter.`)
    expect(drawn(view.state)).toEqual([])
    const at = 9 + open.length
    view.dispatch({ changes: { from: at, insert: '>' } })
    expect(drawn(view.state)).toEqual([`svg 9-${String(at + 1)}`])
    view.dispatch({ changes: { from: at, to: at + 1 } })
    expect(drawn(view.state)).toEqual([])
  })
})

describe('the HTML switch (ISC-1479)', () => {
  it('draws it with the setting on and not with it off, in every open view', () => {
    const open = [mount(around(ONE_LINE)), mount(around(INKSCAPE))]
    const counts = (): number[] => open.map((view) => drawn(view.state).length)
    expect(counts()).toEqual([1, 1])
    applySettingsText('{"editor": {"html": false}}')
    expect(counts()).toEqual([0, 0])
    expect(
      scanBlocks(blockStateOf(around(LINES), 0, [htmlSetting]), [{ from: 0, to: 60 }]),
    ).toEqual([])
    applySettingsText('{"editor": {"html": true}}')
    expect(counts()).toEqual([1, 1])
  })
})

describe('typing elsewhere (ISC-1480)', () => {
  it('reads a big SVG once and keeps its picture', () => {
    const start = '<svg viewBox="0 0 9 9"><desc>'
    const svg = `${start}${'x'.repeat(MAX_SVG - start.length - 13)}</desc></svg>`
    expect(svg).toHaveLength(MAX_SVG)
    const parse = vi.spyOn(DOMParser.prototype, 'parseFromString')
    const view = mount(around(svg))
    const img = view.contentDOM.querySelector('.cm-md-svg-block img')
    expect(img).not.toBeNull()
    const before = parse.mock.calls.length
    expect(before).toBe(2) // as HTML, and the file written from it
    for (let n = 0; n < 5; n++)
      view.dispatch({ changes: { from: view.state.doc.length, insert: 'a' } })
    view.dispatch({ changes: { from: 0, insert: 'b' } })
    expect(parse.mock.calls.length).toBe(before)
    expect(view.contentDOM.querySelector('.cm-md-svg-block img')).toBe(img)
  })
})
