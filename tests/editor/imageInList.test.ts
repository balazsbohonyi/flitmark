// @vitest-environment jsdom
/**
 * Images in list items (issue #46: ISC-1652 to ISC-1655). jsdom loads no picture and has no layout,
 * so a test fires the load itself; where the picture stands is checked in the real app.
 */
import { history, undo } from '@codemirror/commands'
import { runScopeHandlers, type EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { htmlSetting } from '@/editor/html'
import {
  imageContext,
  resetImageSizes,
  scanBlocks,
  selectedImageOf,
  type BlockItem,
  type ImageItem,
} from '@/editor/livePreview/blocks'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { blockStateOf, mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
  resetImageSizes()
})

const context = imageContext.of({
  folder: () => '/notes/docs',
  boundary: () => null,
  url: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
})

function mount(doc: string, reading = false): EditorView {
  const view = mountPreview(doc, 0, [context, history(), readingSlot()])
  views.push(view)
  const effect = reading ? readingEffect(view.state, true) : null
  if (effect !== null) view.dispatch({ effects: effect })
  return view
}
function blocks(doc: string): BlockItem[] {
  return scanBlocks(blockStateOf(doc, 0, [htmlSetting, context]), [{ from: 0, to: doc.length }])
}
const images = (doc: string): ImageItem[] =>
  blocks(doc).filter((item): item is ImageItem => item.kind === 'image')

const MD = '![a](a.png)'
const TAG = '<img src="a.png" alt="a">'

describe('an image on a line of its own under an item (ISC-1652)', () => {
  it.each([
    ['under a bullet', '- item\n\n  @\n\n- next', '  ', ''],
    ['under a number', '1. item\n\n   @\n\n2. next', '   ', ''],
    ['under a nested item', '- a\n  - b\n\n    @\n\n  - c', '    ', '  '],
    ['under a task', '- [ ] item\n\n  @\n\n- next', '  ', ''],
    ['on the second line of an item', '- item\n  @\n- next', '  ', ''],
  ])('%s', (_name, shape, indent, shift) => {
    for (const image of [MD, TAG]) {
      const doc = `top\n\n${shape.replace('@', image)}\n\nend`
      const found = images(doc)
      expect(found, doc).toHaveLength(1)
      const line = doc.lastIndexOf('\n', doc.indexOf(image)) + 1
      expect(found[0]).toMatchObject({
        block: true,
        from: line,
        to: line + indent.length + image.length,
        src: 'asset://localhost/%2Fnotes%2Fdocs%2Fa.png',
        indent,
        shift,
      })
    }
  })

  it.each([false, true])('stands beside an invisible indent, reading view %s', (reading) => {
    const view = mount(`top\n\n1. item\n\n   ${MD}\n\nend`, reading)
    const wrap = view.contentDOM.querySelector('.cm-md-image-block.cm-md-image-indented')
    const [gap, frame] = [...(wrap?.children ?? [])]
    expect(gap?.className).toBe('cm-md-table-indent')
    expect(gap?.textContent).toBe('1. ')
    expect(frame?.className).toContain('cm-md-image-frame')
  })

  it('keeps the gap below a list it ends when text follows', () => {
    // A picture that ends the list, with a heading on the next line.
    const doc = `top\n\n- item\n\n  ${MD}\n# head`
    expect(images(doc)[0]?.listEnd).toBe(true)
    expect(mount(doc).contentDOM.querySelector('.cm-md-image-block.cm-md-list-end')).not.toBeNull()
  })

  it('has no indent at the top level', () => {
    expect(images(`top\n\n  ${MD}\n\nend`)[0]).toMatchObject({ block: true, indent: '', shift: '' })
  })
})

describe('an image in the text of an item (ISC-1653)', () => {
  it.each([
    ['in the middle', '- press @ now'],
    ['after a bullet', '- @'],
    ['after a number', '1. @'],
    ['after a checkbox', '- [x] @'],
    ['after a bullet, with text below', '- @\n  text'],
  ])('%s', (_name, shape) => {
    for (const image of [MD, TAG]) {
      const doc = `top\n\n${shape.replace('@', image)}\n- next\n\nend`
      const found = images(doc)
      expect(found, doc).toHaveLength(1)
      const at = doc.indexOf(image)
      expect(found[0]).toMatchObject({ block: false, from: at, to: at + image.length })
      const view = mount(doc)
      expect(view.contentDOM.querySelector('.cm-line .cm-md-image')).not.toBeNull()
    }
  })
})

describe('selecting, resizing and deleting it (ISC-1654)', () => {
  const press = async (view: EditorView): Promise<void> => {
    view.contentDOM
      .querySelector('.cm-md-image-frame img')
      ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    const img = view.contentDOM.querySelector('.cm-md-image-frame img')
    if (img === null) throw new Error('no picture')
    Object.defineProperty(img, 'naturalWidth', { value: 400, configurable: true })
    Object.defineProperty(img, 'naturalHeight', { value: 300, configurable: true })
    img.dispatchEvent(new Event('load'))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }
  /** Drags the handle by `by` pixels. The frame is `width` wide and stands `left` into its widget. */
  const drag = (view: EditorView, width: number, by: number, left = 0): void => {
    const handle = view.contentDOM.querySelector('.cm-md-image-handle')
    const frame = view.contentDOM.querySelector('.cm-md-image-frame')
    if (handle === null || frame === null) throw new Error('no handle')
    frame.getBoundingClientRect = () => new DOMRect(left, 0, width, 0)
    view.contentDOM.getBoundingClientRect = () => new DOMRect(0, 0, 500, 0)
    for (const [type, x] of [
      ['pointerdown', 100],
      ['pointermove', 100 + by],
      ['pointerup', 100 + by],
    ] as const)
      handle.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x }),
      )
  }
  const RESIZED = '<img src="a.png" alt="a" width="250"/>'

  it.each([
    ['alone on its line', '- item\n\n  @\n\n- next', ''],
    ['on the second line, text below', '- item\n  @\n  more *text*', ''],
    ['in text', '- press @ now\n  more *text*', ''],
    ['after the marker', '- @\n- next', ''],
    // Without the blank line, the text below would be raw HTML.
    ['after the marker, text below', '- @\n  more *text*', '\n'],
    ['alone, first line of a paragraph, text below', '- item\n\n  @\n  more *text*', '\n'],
  ])('%s', async (_name, shape, added) => {
    const doc = `top\n\n${shape.replace('@', MD)}\n\nend`
    const view = mount(doc)
    await press(view)
    drag(view, 200, 50)
    const after = `top\n\n${shape.replace('@', RESIZED + added)}\n\nend`
    expect(view.state.doc.toString()).toBe(after)
    expect(images(after)).toHaveLength(1)
    expect(images(after)[0]).toMatchObject({ html: true, width: 250 })
    expect(selectedImageOf(view.state)).not.toBeNull()
    expect(view.contentDOM.querySelector('.cm-md-image-selected')).not.toBeNull()
    if (shape.includes('*text*'))
      expect(view.contentDOM.querySelector('.cm-line .cm-md-em')?.textContent).toBe('text')
    undo(view)
    expect(view.state.doc.toString()).toBe(doc)
  })

  it('is made no wider than the room beside the indent', async () => {
    const view = mount(`top\n\n- item\n\n  ${MD}\n\nend`)
    await press(view)
    drag(view, 200, 900, 40)
    expect(images(view.state.doc.toString())[0]?.width).toBe(460)
  })

  it('Delete takes the picture and leaves the item and its marker', async () => {
    for (const [shape, left] of [
      ['- item\n\n  @\n\n- next', '- item\n\n\n\n- next'],
      ['- @\n- next', '- \n- next'],
    ] as const) {
      const view = mount(`top\n\n${shape.replace('@', MD)}\n\nend`)
      await press(view)
      const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })
      expect(runScopeHandlers(view, event, 'editor')).toBe(true)
      expect(view.state.doc.toString()).toBe(`top\n\n${left}\n\nend`)
    }
  })
})

describe('what is not drawn as a picture there (ISC-1655)', () => {
  it('leaves a list in a quote as source', () => {
    for (const image of [MD, TAG])
      for (const shape of ['> - @', '> - a\n>\n>   @', '> - press @ now', '- a\n\n  > @'])
        expect(blocks(`top\n\n${shape.replace('@', image)}\n\nend`)).toEqual([])
  })

  it('draws an HTML block that holds more than pictures as one block, as before', () => {
    const doc = `top\n\n- item\n\n  <p>\n  ${TAG}\n  text\n  </p>\n\nend`
    expect(blocks(doc).map((item) => item.kind)).toEqual(['html'])
    const two = `top\n\n- item\n\n  ${TAG}\n  <b>text</b>\n\nend`
    expect(blocks(two).map((item) => item.kind)).toEqual(['html'])
  })

  it('draws two tags on two lines as two pictures', () => {
    expect(images(`top\n\n- item\n\n  ${TAG}\n  ${TAG}\n\nend`)).toHaveLength(2)
  })
})
