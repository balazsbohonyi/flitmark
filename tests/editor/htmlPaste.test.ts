// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { createState } from '@/editor/create'
import { htmlToMarkdown } from '@/editor/htmlToMarkdown'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { clearCommands, runCommand } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { findPane } from '@/workbench/splitTree'
import { resetWorkbench, workbenchLayout } from '@/workbench/store'

function dispatchHtmlPaste(
  view: EditorView,
  html: string,
  plain: string,
  extraTypes: readonly string[] = [],
): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const types = ['text/plain', ...(html ? ['text/html'] : []), ...extraTypes]
  Object.defineProperty(event, 'clipboardData', {
    value: {
      types,
      items: [],
      files: [],
      getData: (type: string) => {
        if (type === 'text/html') return html
        if (type === 'text/plain') return plain
        return ''
      },
    },
  })
  view.contentDOM.dispatchEvent(event)
  return event
}

describe('htmlToMarkdown conversion (ISC-1725, ISC-1726)', () => {
  it('converts headings, paragraphs, emphasis, strikethrough, inline code, links and images', () => {
    expect(
      htmlToMarkdown(
        '<h2>Title</h2><p>Hello <strong>bold</strong>, <em>italic</em>, <del>old</del> and <code>x</code>.</p>',
      ),
    ).toBe('## Title\n\nHello **bold**, *italic*, ~~old~~ and `x`.')
    expect(
      htmlToMarkdown(
        '<p>See <a href="https://example.com/a">the docs</a> and <img src="https://example.com/p.png" alt="Logo"></p>',
      ),
    ).toBe('See [the docs](https://example.com/a) and ![Logo](https://example.com/p.png)')
    // Backticks inside inline code use double backticks.
    expect(htmlToMarkdown('<p>Use <code>a`b</code></p>')).toBe('Use ``a`b``')
    // Leading/trailing spaces inside <strong> stay outside markers.
    expect(htmlToMarkdown('<p>Hello<strong> world </strong>!</p>')).toBe('Hello **world** !')
  })

  it('converts fenced code blocks with language hints, nested lists, task lists, quotes, hr and simple tables', () => {
    expect(htmlToMarkdown('<pre><code class="language-ts">const n = 1;\n</code></pre>')).toBe(
      '```ts\nconst n = 1;\n```',
    )
    expect(htmlToMarkdown('<ul><li>One<ul><li>Nested</li></ul></li><li>Two</li></ul>')).toBe(
      '- One\n  - Nested\n- Two',
    )
    expect(htmlToMarkdown('<ol><li>First</li><li>Second</li></ol>')).toBe('1. First\n2. Second')
    expect(
      htmlToMarkdown(
        '<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Todo</li></ul>',
      ),
    ).toBe('- [x] Done\n- [ ] Todo')
    expect(htmlToMarkdown('<blockquote><p>Quoted line</p></blockquote><hr><p>After</p>')).toBe(
      '> Quoted line\n\n---\n\nAfter',
    )
    expect(
      htmlToMarkdown(
        '<table><thead><tr><th>Name</th><th align="right">Count</th></tr></thead><tbody><tr><td>A | B</td><td>42</td></tr></tbody></table>',
      ),
    ).toBe('| Name | Count |\n| --- | ---: |\n| A \\| B | 42 |')
  })

  it('strips scripts, styles, event handlers and unsafe URLs (ISC-1726)', () => {
    const hostile =
      '<style>body{display:none}</style><script>alert(1)</script>' +
      '<p onclick="evil()">Click <a href="javascript:alert(1)">bad</a> and ' +
      '<a href="data:text/html,boom">data</a> and <a href="https://safe.example">good</a> ' +
      '<img src="javascript:evil()" alt="nope"></p><iframe src="https://evil.example">x</iframe>'
    expect(htmlToMarkdown(hostile)).toBe('Click bad and data and [good](https://safe.example) nope')
  })

  it('returns null for non-semantic plain/styled editor wrappers (ISC-1727)', () => {
    expect(
      htmlToMarkdown('<div style="font-family:monospace"><span>const x = 1</span></div>'),
    ).toBeNull()
    expect(htmlToMarkdown('<span>just plain words</span>')).toBeNull()
    expect(htmlToMarkdown('')).toBeNull()
  })
})

describe('paste handler integration and guards (ISC-1727, ISC-1728)', () => {
  const views: EditorView[] = []
  afterEach(() => {
    for (const v of views.splice(0)) v.destroy()
  })

  it('converts semantic HTML on Ctrl+V and undoes in one step (ISC-1728)', () => {
    const parent = document.createElement('div')
    const view = new EditorView({ state: createState('Before '), parent })
    views.push(view)
    view.dispatch({ selection: EditorSelection.cursor(7) })
    const ev = dispatchHtmlPaste(view, '<p><strong>bold</strong> text</p>', 'bold text')
    expect(ev.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe('Before **bold** text')
    undo(view)
    expect(view.state.doc.toString()).toBe('Before ')
  })

  it('skips HTML conversion inside code blocks/inline code, for vscode-editor-data, URL-over-selection, plain source and read-only (ISC-1727)', () => {
    const parent = document.createElement('div')

    // Inside fenced code block -> pastes plain text, not **bold**
    const fenced = new EditorView({
      state: createState('```ts\n\n```').update({ selection: EditorSelection.cursor(6) }).state,
      parent,
    })
    views.push(fenced)
    ensureSyntaxTree(fenced.state, fenced.state.doc.length, 5000)
    dispatchHtmlPaste(fenced, '<p><strong>bold</strong></p>', 'bold')
    expect(fenced.state.doc.toString()).toBe('```ts\nbold\n```')

    // Inside inline code -> pastes plain text, not **bold**
    const inline = new EditorView({
      state: createState('``').update({ selection: EditorSelection.cursor(1) }).state,
      parent,
    })
    views.push(inline)
    ensureSyntaxTree(inline.state, inline.state.doc.length, 5000)
    dispatchHtmlPaste(inline, '<p><strong>bold</strong></p>', 'bold')
    expect(inline.state.doc.toString()).toBe('`bold`')

    // VS Code clipboard marker -> pastes plain text, not **const x = 1**
    const vs = new EditorView({ state: createState(''), parent })
    views.push(vs)
    dispatchHtmlPaste(vs, '<p><strong>const x = 1</strong></p>', 'const x = 1', [
      'vscode-editor-data',
    ])
    expect(vs.state.doc.toString()).toBe('const x = 1')

    // URL pasted over selection takes precedence over HTML
    const urlView = new EditorView({
      state: createState('See docs here').update({ selection: EditorSelection.single(4, 8) }).state,
      parent,
    })
    views.push(urlView)
    ensureSyntaxTree(urlView.state, urlView.state.doc.length, 5000)
    dispatchHtmlPaste(
      urlView,
      '<a href="https://example.com">https://example.com</a>',
      'https://example.com',
    )
    expect(urlView.state.doc.toString()).toBe('See [docs](https://example.com) here')

    // Plain-source tab (no parser -> no smartPaste) -> pastes plain text
    const plain = new EditorView({
      state: createState('', [], { parser: false }),
      parent,
    })
    views.push(plain)
    dispatchHtmlPaste(plain, '<p><strong>bold</strong></p>', 'bold')
    expect(plain.state.doc.toString()).toBe('bold')

    // Read-only view -> unchanged
    const locked = new EditorView({
      state: createState('Keep', [EditorState.readOnly.of(true)]),
      parent,
    })
    views.push(locked)
    dispatchHtmlPaste(locked, '<p><strong>bold</strong></p>', 'bold')
    expect(locked.state.doc.toString()).toBe('Keep')
  })
})

describe('Paste as Plain Text command (ISC-1729, ISC-1730)', () => {
  let host: MockHost
  let removeCommands: () => void

  beforeEach(() => {
    host = createMockHost({ files: { 'C:/n/a.md': 'See docs here\n' } })
    setHost(host)
    resetWorkbench()
    resetDocuments()
    removeCommands = registerDefaultCommands()
  })

  afterEach(() => {
    removeCommands()
    clearCommands()
    resetDocuments()
    resetWorkbench()
    setHost(undefined)
  })

  it('inserts plain clipboard text without URL wrapping or HTML conversion and normalizes CRLF', async () => {
    await openPath('C:/n/a.md')
    const tab = findPane(workbenchLayout.value, workbenchLayout.value.activePane)?.activeTab
    if (tab === null || tab === undefined) throw new Error('no tab')
    const follower = followerOfTab(tab)
    if (follower === undefined) throw new Error('no follower')
    follower.dispatch({ selection: EditorSelection.single(4, 8) })
    host.clipboardText = 'https://example.com\r\nsecond'
    await runCommand(COMMAND_IDS.pastePlain)
    expect(follower.state.doc.toString()).toBe('See https://example.com\nsecond here\n')
  })
})
