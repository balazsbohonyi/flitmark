// @vitest-environment jsdom
// ISC-1786: pure CM6 hit-testing for the themed editor right-click context menu.
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { inspectEditorContext, isLocalLinkTarget, toggleFoldAtHeader } from '@/editor/contextMenu'
import { createState } from '@/editor/create'
import { livePreview } from '@/editor/livePreview'
import { readingPage } from '@/editor/readingView'
import { isSectionFoldedAtLine, sectionFolding } from '@/editor/sectionFold'

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

afterEach(() => {
  document.body.replaceChildren()
})

function mountView(doc: string, extra: Extension = []): EditorView {
  const parent = document.createElement('div')
  document.body.append(parent)
  const view = new EditorView({
    state: createState(doc, [sectionFolding(), extra]),
    parent,
  })
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  return view
}

describe('isLocalLinkTarget (ISC-1786)', () => {
  it('distinguishes relative files and #anchors from web and mailto schemes', () => {
    expect(isLocalLinkTarget('api.md')).toBe(true)
    expect(isLocalLinkTarget('./sub/guide.md#intro')).toBe(true)
    expect(isLocalLinkTarget('../notes.md:12')).toBe(true)
    expect(isLocalLinkTarget('#heading-slug')).toBe(true)
    expect(isLocalLinkTarget('<file with spaces.md>')).toBe(true)
    expect(isLocalLinkTarget('https://example.com/docs')).toBe(false)
    expect(isLocalLinkTarget('http://example.com')).toBe(false)
    expect(isLocalLinkTarget('mailto:hi@example.com')).toBe(false)
    expect(isLocalLinkTarget('//cdn.example.com/a.md')).toBe(false)
    expect(isLocalLinkTarget('')).toBe(false)
  })
})

describe('inspectEditorContext (ISC-1786)', () => {
  const DOC = [
    '# Overview',
    '',
    'See [API](api.md#endpoints) and [Web](https://example.com).',
    '',
    '## Section Two',
    '',
    'Plain paragraph body.',
    '',
    '```ts',
    'const value = 42',
    '```',
    '',
    'Setext Title',
    '------------',
    '',
    'Final line.',
  ].join('\n')

  it('detects local vs external links and returns plain JSON-serializable data', () => {
    const view = mountView(DOC)
    const localPos = DOC.indexOf('[API]') + 2
    view.posAtCoords = () => localPos
    const localSnap = inspectEditorContext(view, 10, 10, null, true)
    expect(localSnap.link).toEqual({ href: 'api.md#endpoints', isLocal: true })
    expect(localSnap.heading).toBeNull()
    expect(localSnap.codeFence).toBeNull()
    expect(() => JSON.stringify(localSnap)).not.toThrow()

    const webPos = DOC.indexOf('[Web]') + 2
    view.posAtCoords = () => webPos
    const webSnap = inspectEditorContext(view, 10, 10, null, true)
    expect(webSnap.link).toEqual({ href: 'https://example.com', isLocal: false })
    view.destroy()
  })

  it('detects HTML block links from clicked [data-href] elements', () => {
    const htmlDoc = 'top\n\n<div><a href="guide.md#start">Guide</a></div>\n\nbottom\n'
    const view = mountView(htmlDoc, [livePreview()])
    const anchor = view.dom.querySelector<HTMLElement>('.cm-md-html-block [data-href]')
    expect(anchor).not.toBeNull()
    const snap = inspectEditorContext(view, 10, 10, anchor, true)
    expect(snap.link).toEqual({ href: 'guide.md#start', isLocal: true })
    view.destroy()
  })

  it('detects ATX and Setext headings, fold state, and toggles folding via toggleFoldAtHeader', () => {
    const view = mountView(DOC)
    const h2Pos = DOC.indexOf('## Section Two') + 4
    view.posAtCoords = () => h2Pos

    const before = inspectEditorContext(view, 10, 10, null, true)
    expect(before.heading).toEqual({
      line: 5,
      headerFrom: DOC.indexOf('## Section Two'),
      level: 2,
      text: 'Section Two',
      slug: 'section-two',
      foldable: true,
      folded: false,
    })

    expect(toggleFoldAtHeader(view, before.heading!.headerFrom)).toBe(true)
    expect(isSectionFoldedAtLine(view.state, 5)).toBe(true)

    const after = inspectEditorContext(view, 10, 10, null, true)
    expect(after.heading?.folded).toBe(true)

    // Setext underline line also resolves to the Setext heading.
    const setextPos = DOC.indexOf('------------') + 2
    view.posAtCoords = () => setextPos
    const setextSnap = inspectEditorContext(view, 10, 10, null, true)
    expect(setextSnap.heading?.text).toBe('Setext Title')
    expect(setextSnap.heading?.slug).toBe('setext-title')
    expect(setextSnap.heading?.line).toBe(13)
    view.destroy()
  })

  it('detects foldable fenced code blocks on the fence or inside the block', () => {
    const view = mountView(DOC)
    const codePos = DOC.indexOf('const value = 42') + 3
    view.posAtCoords = () => codePos

    const openSnap = inspectEditorContext(view, 10, 10, null, true)
    expect(openSnap.heading).toBeNull()
    expect(openSnap.codeFence).toEqual({
      line: 9,
      headerFrom: DOC.indexOf('```ts'),
      folded: false,
    })

    expect(toggleFoldAtHeader(view, openSnap.codeFence!.headerFrom)).toBe(true)
    const fenceLinePos = DOC.indexOf('```ts') + 1
    view.posAtCoords = () => fenceLinePos
    const closedSnap = inspectEditorContext(view, 10, 10, null, true)
    expect(closedSnap.codeFence?.folded).toBe(true)
    view.destroy()
  })

  it('preserves an existing selection when right-clicking inside it and moves caret when outside', () => {
    const view = mountView(DOC)
    const start = DOC.indexOf('Plain paragraph')
    const end = start + 'Plain paragraph'.length
    view.dispatch({ selection: { anchor: start, head: end } })

    // Inside selection -> preserved.
    view.posAtCoords = () => start + 5
    const inside = inspectEditorContext(view, 10, 10, null, true)
    expect(inside.hasSelection).toBe(true)
    expect(view.state.selection.main.from).toBe(start)
    expect(view.state.selection.main.to).toBe(end)

    // Outside selection -> caret moves to click position.
    const outsidePos = DOC.indexOf('Final line.') + 2
    view.posAtCoords = () => outsidePos
    const outside = inspectEditorContext(view, 10, 10, null, true)
    expect(outside.hasSelection).toBe(false)
    expect(view.state.selection.main.empty).toBe(true)
    expect(view.state.selection.main.head).toBe(outsidePos)
    view.destroy()
  })

  it('detects headings and links in Reading view without dispatching selection changes', () => {
    const view = mountView(DOC, [readingPage])
    const beforeSel = view.state.selection
    const h2Pos = DOC.indexOf('## Section Two') + 4
    view.posAtCoords = () => h2Pos

    const snap = inspectEditorContext(view, 10, 10, null, true)
    expect(snap.isReading).toBe(true)
    expect(snap.isReadOnly).toBe(true)
    expect(snap.heading?.slug).toBe('section-two')
    expect(view.state.selection.eq(beforeSel)).toBe(true)
    view.destroy()
  })

  it('reports isReadOnly and omits Markdown headings/fences for non-Markdown documents', () => {
    const view = mountView('# Not markdown\n```\ncode\n```', [EditorState.readOnly.of(true)])
    view.posAtCoords = () => 2
    const snap = inspectEditorContext(view, 10, 10, null, false)
    expect(snap.isMarkdown).toBe(false)
    expect(snap.isReadOnly).toBe(true)
    expect(snap.heading).toBeNull()
    expect(snap.codeFence).toBeNull()
    view.destroy()
  })
})
