// @vitest-environment jsdom
/**
 * The whole hostile fixture in one live preview (P10-T2, ISC-1566): every kind of content the preview
 * draws is in it with hostile input, each kind is drawn, and nothing of it reaches the page that
 * could run, load or lead somewhere. jsdom loads nothing and has no CSP, so what the real window
 * sends is ISC-19's and ISC-1558's to show.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadEngines } from '@/editor/diagram'
import { imageContext } from '@/editor/livePreview/blocks'
import { loadKatex } from '@/editor/math'
import { drawn, mountPreview } from '../helpers/blocks'

const HOSTILE = readFileSync(join(import.meta.dirname, '../fixtures/hostile.md'), 'utf8')

const context = imageContext.of({
  folder: () => '/notes/docs',
  boundary: () => null,
  url: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
})

beforeAll(async () => {
  await Promise.all([loadEngines(), loadKatex()])
})

const views: EditorView[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
})

/** The part of the fixture from the heading `title` up to the next one. */
function section(title: string): string {
  const from = HOSTILE.indexOf(`## ${title}\n`)
  if (from < 0) throw new Error(`no section ${title}`)
  const to = HOSTILE.indexOf('\n## ', from + 1)
  return HOSTILE.slice(from, to < 0 ? undefined : to + 1)
}

function mount(doc: string): EditorView {
  const view = mountPreview(doc, 0, context)
  views.push(view)
  return view
}

/** What may be the address of something on the page: an https picture, a file of the folder, an SVG as data. */
const LOADABLE = /^(?:https:\/\/|asset:\/\/localhost\/%2Fnotes%2Fdocs%2F|data:image\/svg\+xml;)/

function expectInert(view: EditorView): void {
  expect(
    view.dom.querySelector('script, iframe, object, embed, form, video, link, meta, foreignObject'),
  ).toBeNull()
  for (const element of view.dom.querySelectorAll('*')) {
    for (const { name, value } of element.attributes) {
      const where = `${element.tagName} ${name}="${value.slice(0, 80)}"`
      expect(name, where).not.toMatch(/^on|^srcset$|^poster$/i)
      if (name === 'src') expect(value, where).toMatch(LOADABLE)
      // A diagram points at its own parts (`#arrow`); nothing else has an address to follow.
      if (/^(?:xlink:)?href$/.test(name)) expect(value, where).toMatch(/^#/)
      if (name !== 'src' && !name.startsWith('data-')) {
        expect(value, where).not.toMatch(/url\(\s*['"]?(?!#)[a-z/]|javascript:/i)
      }
    }
  }
  for (const style of view.dom.querySelectorAll('style')) {
    expect(style.textContent).not.toMatch(/@import|url\(\s*['"]?(?!#)/i)
  }
  expect(document.title).toBe('')
}

describe('the hostile fixture in the preview (ISC-1566)', () => {
  it('draws its HTML block from the allowlist, with no address that loads', () => {
    const view = mount(section('HTML block'))
    expect(view.contentDOM.textContent).toContain('The text of the block.')
    expect(drawn(view.state).map((block) => block.split(' ')[0])).toEqual(['html'])
    expect(view.contentDOM.querySelectorAll('.cm-md-html-block img')).toHaveLength(0)
    expect(view.contentDOM.querySelector('[data-href]')).toBeNull()
    expectInert(view)
  })

  it('draws its HTML table with its text alone, and no span or width without end (ISC-1649)', () => {
    const view = mount(section('HTML table'))
    const table = view.contentDOM.querySelector<HTMLElement>('table.cm-md-html-table')
    expect(table?.textContent).toContain('A hostile table')
    expect(table?.textContent).toContain('a script link in a cell')
    expect(table?.textContent).not.toMatch(/ran/)
    expect(table?.getAttribute('style')).toBeNull()
    expect(table?.id).toBe('')
    const cells = [...(table?.querySelectorAll('td') ?? [])]
    expect(cells.map((cell) => [cell.colSpan, cell.rowSpan])).toEqual([
      [100, 100],
      [1, 1],
    ])
    expect(cells.map((cell) => cell.getAttribute('style'))).toEqual([null, null])
    expect(table?.querySelector('img, [data-href]')).toBeNull()
    expectInert(view)
  })

  it('draws its SVG as one picture and puts no element of it in the page', () => {
    const view = mount(section('Standalone SVG'))
    expect(drawn(view.state).map((block) => block.split(' ')[0])).toEqual(['svg'])
    const pictures = view.contentDOM.querySelectorAll('img:not(.cm-widgetBuffer)')
    expect([...pictures].map((img) => img.getAttribute('src')?.slice(0, 19))).toEqual([
      'data:image/svg+xml;',
    ])
    expect(view.contentDOM.querySelector('.cm-md-svg-block svg, image, use')).toBeNull()
    expectInert(view)
  })

  it('draws its formulas with no link, no picture and no style of theirs', () => {
    const view = mount(section('Math'))
    expect(view.contentDOM.querySelectorAll('.cm-md-math').length).toBeGreaterThanOrEqual(6)
    expect(view.contentDOM.querySelector('a, img:not(.cm-widgetBuffer)')).toBeNull()
    expectInert(view)
  })

  it('draws its diagram with its labels as text and its links left out', async () => {
    const view = mount(section('Mermaid'))
    await vi.waitFor(
      () => {
        expect(view.dom.querySelector('.cm-md-diagram > svg')).not.toBeNull()
      },
      { timeout: 10_000 },
    )
    const diagram = view.dom.querySelector('.cm-md-diagram')
    expect(diagram?.textContent).toContain('plain')
    expect(diagram?.querySelector('a, img, image')).toBeNull()
    expectInert(view)
  })

  it('is inert as a whole, top to bottom', () => {
    expectInert(mount(HOSTILE))
  })
})
