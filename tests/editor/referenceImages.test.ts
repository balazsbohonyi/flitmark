// @vitest-environment jsdom
/** Images with their address in a definition elsewhere (issue #47: ISC-1658 to ISC-1662). */
import { history, undo } from '@codemirror/commands'
import { runScopeHandlers, type EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { linkFollower } from '@/editor/links'
import { imageContext, resetImageSizes } from '@/editor/livePreview/blocks'
import { DEFINITION_PAUSE } from '@/editor/livePreview/blocks/field'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
const follow = vi.fn()
afterEach(() => {
  vi.useRealTimers()
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  resetImageSizes()
  follow.mockClear()
})

const context = imageContext.of({
  folder: () => '/notes/docs',
  boundary: () => null,
  url: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
})

function mount(doc: string, reading = false): EditorView {
  const view = mountPreview(doc, 0, [context, history(), readingSlot(), linkFollower.of(follow)])
  views.push(view)
  const effect = reading ? readingEffect(view.state, true) : null
  if (effect !== null) view.dispatch({ effects: effect })
  return view
}
/** The file names of the pictures on the page, `-` for one that was refused. */
const shown = (view: EditorView): string[] =>
  [...view.contentDOM.querySelectorAll('.cm-md-image-frame')].map((frame) =>
    decodeURIComponent(frame.querySelector('img')?.getAttribute('src') ?? '-').replace(/^.*\//, ''),
  )
const replace = (view: EditorView, old: string, now: string): void => {
  const from = view.state.doc.toString().lastIndexOf(old)
  view.dispatch({ changes: { from, to: from + old.length, insert: now } })
}

describe('the three forms are drawn (ISC-1658)', () => {
  it.each([false, true])('with the title of the definition, reading view %s', (reading) => {
    const view = mount(
      'top\n\n![The logo][logo]\n\n![logo][]\n\nsee ![LOGO] here\n\n[logo]: img/l.png "Flitmark"\n\nend',
      reading,
    )
    expect(shown(view)).toEqual(['l.png', 'l.png', 'l.png'])
    const images = [...view.contentDOM.querySelectorAll<HTMLImageElement>('.cm-md-image img')]
    expect(images.map((img) => img.alt)).toEqual(['The logo', 'logo', 'LOGO'])
    expect(images.map((img) => img.parentElement?.dataset.hint)).toEqual(Array(3).fill('Flitmark'))
  })

  it('in a list item and in a table cell', () => {
    const view = mount(
      'top\n\n- item\n\n  ![x][a]\n\n| h |\n|---|\n| ![y][b] |\n\n[a]: a.png\n[b]: b.png\n\nend',
    )
    expect(shown(view)).toEqual(['a.png', 'b.png'])
    expect(view.contentDOM.querySelector('.cm-md-table img')).not.toBeNull()
  })
})

it('shows a new title of the definition in text and in a table (ISC-1660)', () => {
  const view = mount('top\n\n![x][a]\n\n| h |\n|---|\n| ![y][a] |\n\n[a]: a.png "Old"\n\nend')
  const hints = (): (string | undefined)[] =>
    [...view.contentDOM.querySelectorAll<HTMLElement>('.cm-md-image-frame')].map(
      (frame) => frame.dataset.hint,
    )
  expect(hints()).toEqual(['Old', 'Old'])
  replace(view, 'Old', 'New')
  expect(hints()).toEqual(['New', 'New'])
})

describe('what stays source (ISC-1659)', () => {
  it.each([
    ['no definition', ''],
    ['one in a fence', '```\n[a]: a.png\n```'],
    ['one in an HTML block', '<div>\n[a]: a.png\n</div>'],
    ['one inside a paragraph', 'text\n[a]: a.png'],
  ])('%s', (_name, definition) => {
    const view = mount(`top\n\n![x][a]\n\n${definition}\n\nend`)
    expect(shown(view)).toEqual([])
    expect(view.contentDOM.textContent).toContain('![x][a]')
  })
})

describe('an edit of the definition alone (ISC-1660)', () => {
  const filler = 'A paragraph of text.\n\n'.repeat(5)
  const doc = `top\n\n![x][a]\n\nin ![a] text\n\n| h |\n|---|\n| ![y][a] |\n\n${filler}[a]: a.png\n\nend`

  it('changes every image that uses it, and undo puts them back', () => {
    const view = mount(doc)
    expect(shown(view)).toEqual(['a.png', 'a.png', 'a.png'])
    replace(view, 'a.png', 'b.png')
    expect(shown(view)).toEqual(['b.png', 'b.png', 'b.png'])
    undo(view)
    expect(shown(view)).toEqual(['a.png', 'a.png', 'a.png'])
  })

  it('waits for a pause while an address is typed, so no half of one is asked for', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const view = mount(doc)
    const at = (): number => view.state.doc.toString().indexOf('.png')
    for (const letter of 'bcd') {
      view.dispatch({ changes: { from: at(), insert: letter }, userEvent: 'input.type' })
      vi.advanceTimersByTime(DEFINITION_PAUSE - 1)
      expect(shown(view)).toEqual(['a.png', 'a.png', 'a.png'])
    }
    // A caret that leaves, or a key elsewhere, does not start the wait again.
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' })
    vi.advanceTimersByTime(1)
    expect(shown(view)).toEqual(['abcd.png', 'abcd.png', 'abcd.png'])
    view.dispatch({ changes: { from: at() - 1, to: at() }, userEvent: 'delete.backward' })
    expect(shown(view)).toEqual(['abcd.png', 'abcd.png', 'abcd.png'])
    // Undo (the deletion, the key elsewhere, the letters) does not wait.
    for (let i = 0; i < 3; i++) undo(view)
    expect(shown(view)).toEqual(['a.png', 'a.png', 'a.png'])
  })

  it('takes the images away with it, and brings them back', () => {
    const view = mount(doc)
    replace(view, '[a]: a.png', '')
    expect(shown(view)).toEqual([])
    replace(view, '\n\nend', '\n\n[a]: c.png "New"\n\nend')
    expect(shown(view)).toEqual(['c.png', 'c.png', 'c.png'])
    expect(view.contentDOM.querySelector<HTMLElement>('.cm-md-image-frame')?.dataset.hint).toBe(
      'New',
    )
  })

  it('counts when the definition is fenced off', () => {
    const view = mount(doc)
    replace(view, '[a]: a.png', '```\n[a]: a.png\n```')
    expect(shown(view)).toEqual([])
  })

  it('leaves images of another label alone', () => {
    const view = mount(`top\n\n![x][a]\n\n![y][b]\n\n[a]: a.png\n[b]: b.png\n\nend`)
    const second = view.contentDOM.querySelectorAll('.cm-md-image img')[1]
    replace(view, 'a.png', 'c.png')
    expect(shown(view)).toEqual(['c.png', 'b.png'])
    expect(view.contentDOM.querySelectorAll('.cm-md-image img')[1]).toBe(second)
  })

  it('turns a callout into a quote, as on GitHub, and back', () => {
    const view = mount('top\n\n> [!NOTE]\n> text\n\n> [!TIP]\n> text\n\nend')
    const titles = (): string[] =>
      [...view.contentDOM.querySelectorAll('.cm-md-callout-title')].map((e) => e.textContent)
    expect(titles()).toEqual(['Note', 'Tip'])
    replace(view, '\n\nend', '\n\n[!note]: x.md\n\nend')
    expect(titles()).toEqual(['Tip'])
    undo(view)
    expect(titles()).toEqual(['Note', 'Tip'])
  })
})

describe('selecting, deleting and following one (ISC-1661)', () => {
  const press = (view: EditorView, init: MouseEventInit = {}): void => {
    view.contentDOM
      .querySelector('.cm-md-image-frame img')
      ?.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init }),
      )
  }

  it('gets the outline, no handle, and goes with Delete', async () => {
    const view = mount('top\n\nin ![x][a] text\n\n[a]: a.png\n\nend')
    press(view)
    const img = view.contentDOM.querySelector('.cm-md-image-frame img')
    if (img === null) throw new Error('no picture')
    Object.defineProperty(img, 'naturalWidth', { value: 400 })
    Object.defineProperty(img, 'naturalHeight', { value: 300 })
    img.dispatchEvent(new Event('load'))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    expect(
      view.contentDOM.querySelector('.cm-md-image-selected .cm-md-image-loaded'),
    ).not.toBeNull()
    expect(view.contentDOM.querySelector('.cm-md-image-handle')).toBeNull()
    const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
    runScopeHandlers(view, event, 'editor')
    expect(view.state.doc.toString()).toBe('top\n\nin  text\n\n[a]: a.png\n\nend')
  })

  it('in a link follows the link', () => {
    const view = mount(
      'top\n\n[![x][a]](https://example.com) [![x][a]][b]\n\n[a]: a.png\n[b]: b.md',
    )
    press(view, { ctrlKey: true })
    expect((follow.mock.calls[0]?.[0] as { href: string }).href).toBe('https://example.com')
  })
})

describe('addresses (ISC-1662)', () => {
  it.each([
    'http://example.com/a.png',
    'file:///C:/a.png',
    'C:\\a.png',
    '\\\\host\\share\\a.png',
    '//host/share/a.png',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    '../../outside.png',
    '/etc/a.png',
    '<//host/a b.png>',
  ])('refuses %s in a definition', (address) => {
    const view = mount(`top\n\n![x][a]\n\n| h |\n|---|\n| ![x][a] |\n\n[a]: ${address}\n\nend`)
    expect(shown(view)).toEqual(['-', '-'])
    expect(view.contentDOM.querySelector('img:not(.cm-widgetBuffer)')).toBeNull()
  })
})
