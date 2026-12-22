// @vitest-environment jsdom
/**
 * Glow-inspired Markdown Source view highlighting (P9.3-T63, ISC-1404 to ISC-1407).
 *
 * Tests the real `PaneEditor` (live, reading, source) and plain-source states, checking both the
 * DOM span classes and the resolved CSS cascade (`getComputedStyle`) across all core constructs,
 * delimiters, nesting, and zero bleed outside `.cm-source-mode`.
 */
import { forceParsing, syntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import { highlightTree, tags as t } from '@lezer/highlight'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Document } from '@/documents/document'
import { createFollowerState, createView } from '@/editor/create'
import { tokenHighlight } from '@/editor/highlight'
import { sourceLanguage } from '@/editor/sourceLanguage'
import { previewEffect, SOURCE_MODE_CLASS } from '@/editor/previewMode'
import { refreshSourceHighlight } from '@/editor/sourceHighlight'
import { applySettingsText, resetSettingsState } from '@/features/settings/store'
import { uniformEndings } from '@/lib/endings'
import { resetSettings, settings } from '@/lib/settings'
import { CONTRAST_PAIRS } from '@/lib/themeTokens'
import type { OpenedFile } from '@/platform'
import { PaneEditor } from '@/workbench/paneEditor'
import type { EditorView } from '@codemirror/view'

vi.setConfig({ testTimeout: 30_000 })

const panes: PaneEditor[] = []
const views: EditorView[] = []

const TOKEN_CSS_VALUES: Readonly<Record<string, string>> = {
  '--source-heading': 'rgb(11, 22, 33)',
  '--source-strong': 'rgb(22, 33, 44)',
  '--source-emphasis': 'rgb(33, 44, 55)',
  '--source-strikethrough': 'rgb(44, 55, 66)',
  '--source-code': 'rgb(55, 66, 77)',
  '--source-code-background': 'rgb(66, 77, 88)',
  '--source-link-text': 'rgb(77, 88, 99)',
  '--source-link-url': 'rgb(88, 99, 110)',
  '--source-list-marker': 'rgb(99, 110, 121)',
  '--source-quote': 'rgb(110, 121, 132)',
  '--source-marker': 'rgb(121, 132, 143)',
  '--syntax-keyword': 'rgb(132, 143, 154)',
  '--syntax-number': 'rgb(143, 154, 165)',
  '--syntax-heading': 'rgb(154, 165, 176)',
  '--syntax-link': 'rgb(165, 176, 187)',
  '--syntax-quote': 'rgb(176, 187, 198)',
  '--syntax-marker': 'rgb(187, 198, 209)',
  '--syntax-type': 'rgb(190, 110, 120)',
  '--syntax-string': 'rgb(120, 190, 130)',
  '--syntax-punctuation': 'rgb(160, 170, 180)',
  '--syntax-comment': 'rgb(130, 140, 150)',
  '--foreground': 'rgb(210, 215, 220)',
  '--background': 'rgb(20, 24, 30)',
}

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

afterEach(() => {
  for (const pane of panes.splice(0)) pane.destroy()
  for (const view of views.splice(0)) view.destroy()
  resetSettings()
  resetSettingsState()
  refreshSourceHighlight()
  document.documentElement.removeAttribute('style')
  document.body.replaceChildren()
})

function installTokenVars(): void {
  for (const [name, value] of Object.entries(TOKEN_CSS_VALUES)) {
    document.documentElement.style.setProperty(name, value)
  }
}

function openDoc(text: string, options: { parser?: boolean } = {}): Document {
  const opened: OpenedFile = {
    id: 1,
    path: '/t/sample.md',
    name: 'sample.md',
    encoding: 'utf-8',
    bom: false,
    readOnly: null,
    size: text.length,
    hash: '0'.repeat(32),
    kind: 'markdown',
    text,
    endings: uniformEndings(),
  }
  return new Document(opened, () => undefined, options)
}

/**
 * The document's follower, parsed far enough to be shown. On a busy machine the first parse can miss
 * the pane's short budget, and the pane would then rightly leave itself empty (CI flake, 2026-12-22).
 */
function readyFollower(doc: Document): ReturnType<Document['followerFor']> {
  const follower = doc.followerFor('main')
  for (let i = 0; i < 100 && !follower.prepare(1000); i++);
  return follower
}

function openPane(
  text: string,
  tabView: 'live' | 'source' | 'reading' = 'source',
  options: { parser?: boolean } = {},
): EditorView {
  installTokenVars()
  const parent = document.createElement('div')
  document.body.append(parent)
  const editor = new PaneEditor(parent)
  panes.push(editor)
  editor.show(readyFollower(openDoc(text, options)), false, false, tabView)
  const view = editor.view
  if (view === undefined) throw new Error('pane view did not mount')
  forceParsing(view, view.state.doc.length, 5000)
  return view
}

/** Finds every text node inside `view.contentDOM` whose exact text matches `target`. */
function spansFor(view: EditorView, target: string): HTMLElement[] {
  const hits: HTMLElement[] = []
  const walker = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode()) !== null) {
    if (node.textContent === target && node.parentElement !== null) {
      hits.push(node.parentElement)
    }
  }
  return hits
}

function spanFor(view: EditorView, target: string, index = 0): HTMLElement {
  const found = spansFor(view, target)[index]
  if (found === undefined) {
    throw new Error(
      `No span found for exact text ${JSON.stringify(target)} (index ${String(index)})`,
    )
  }
  return found
}

function styleOf(view: EditorView, target: string, index = 0): CSSStyleDeclaration {
  return getComputedStyle(spanFor(view, target, index))
}

/** Collects every CSS rule currently mounted in `<style>` or `adoptedStyleSheets`. */
function mountedRules(): { selector: string; body: string }[] {
  const text: string[] = []
  for (const style of document.querySelectorAll('style')) text.push(style.textContent ?? '')
  for (const sheet of document.adoptedStyleSheets) {
    for (const rule of sheet.cssRules) text.push(rule.cssText)
  }
  const found: { selector: string; body: string }[] = []
  for (const match of text.join('\n').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    found.push({
      selector: (match[1] ?? '').replace(/\s+/g, ' ').trim(),
      body: (match[2] ?? '').replace(/\s+/g, ''),
    })
  }
  return found
}

const SAMPLE = [
  '# Heading One',
  '## Heading Two',
  '### Heading Three',
  '#### Heading Four',
  '##### Heading Five',
  '###### Heading Six',
  '',
  'Setext Title',
  '===',
  '',
  'Body with **strong**, __alt__, *italic*, _em_, ~~strike~~, and `inline`.',
  '',
  'Links: [label text](https://example.com) and ![alt text](images/pic.png) and <https://auto.test>.',
  '',
  '- bullet one',
  '* bullet two',
  '+ bullet three',
  '1. ordered item',
  '- [ ] open task',
  '- [x] done task',
  '',
  '> quoted line',
  '',
  '---',
].join('\n')

describe('ISC-1404: Source-only scoping with zero bleed into Live Preview, Reading view and code tabs', () => {
  it('applies --source-* styles strictly in Source view and removes them in Live Preview and Reading view', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    editor.show(readyFollower(openDoc(SAMPLE)), false, false, 'live')
    const view = editor.view
    if (view === undefined) throw new Error('missing view')

    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(false)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)

    editor.setView('reading')
    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(false)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)

    editor.setView('source')
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(true)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)

    editor.setView('live')
    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(false)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
  })

  it('scopes every --source-* CSS rule under .cm-source-mode', () => {
    openPane(SAMPLE, 'source')
    const sourceVarRules = mountedRules().filter((rule) => rule.body.includes('--source-'))
    expect(sourceVarRules.length).toBeGreaterThanOrEqual(10)
    for (const rule of sourceVarRules) {
      expect(rule.selector).toContain(`.${SOURCE_MODE_CLASS}`)
    }
  })

  it('leaves plain-source tabs (large files and code files) free of cm-src-* classes', async () => {
    installTokenVars()
    const view = openPane(SAMPLE, 'source', { parser: false })
    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(true)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)

    const codeParent = document.createElement('div')
    document.body.append(codeParent)
    const doc = createFollowerState({
      doc: openDoc('const x = 1').master.doc,
      parser: false,
      extensions: [sourceLanguage('sample.ts')],
    })
    const codeView = createView(codeParent, doc)
    views.push(codeView)
    await vi.waitFor(() => expect(syntaxTree(codeView.state).length).toBeGreaterThan(0), {
      timeout: 5000,
    })
    expect(codeView.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(true)
    expect(codeView.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
  })
})

describe('ISC-1405: Core Markdown constructs in Source view', () => {
  it('styles H1 through H6 and Setext headings with --source-heading bold at uniform monospace size', () => {
    const view = openPane(SAMPLE, 'source')
    const sizes = new Set<string>()
    for (const text of [
      ' Heading One',
      ' Heading Two',
      ' Heading Three',
      ' Heading Four',
      ' Heading Five',
      ' Heading Six',
      'Setext Title',
    ]) {
      const style = styleOf(view, text)
      expect(style.color, text).toBe(TOKEN_CSS_VALUES['--source-heading'])
      expect(style.fontWeight, text).toBe('650')
      sizes.add(style.fontSize)
    }
    expect(sizes.size).toBe(1)
  })

  it('styles strong, emphasis and strikethrough with their dedicated tokens and traits', () => {
    const view = openPane(SAMPLE, 'source')
    for (const word of ['strong', 'alt']) {
      const s = styleOf(view, word)
      expect(s.color, word).toBe(TOKEN_CSS_VALUES['--source-strong'])
      expect(s.fontWeight, word).toBe('700')
    }
    for (const word of ['italic', 'em']) {
      const s = styleOf(view, word)
      expect(s.color, word).toBe(TOKEN_CSS_VALUES['--source-emphasis'])
      expect(s.fontStyle, word).toBe('italic')
    }
    const strike = styleOf(view, 'strike')
    expect(strike.color).toBe(TOKEN_CSS_VALUES['--source-strikethrough'])
    expect(strike.textDecorationLine).toContain('line-through')
  })

  it('styles inline code with --source-code on --source-code-background with no border or horizontal padding', () => {
    const view = openPane(SAMPLE, 'source')
    const code = styleOf(view, 'inline')
    expect(code.color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(code.backgroundColor).toBe(TOKEN_CSS_VALUES['--source-code-background'])
    expect(code.borderTopWidth).toBe('0px')
    expect(code.borderLeftWidth).toBe('0px')
    expect(code.paddingLeft).toBe('0px')
    expect(code.paddingRight).toBe('0px')
  })

  it('keeps fenced code on a flat background with language --syntax-* colors and dimmed fences', async () => {
    const doc = '```js\nconst answer = 42\n```\n'
    const view = openPane(doc, 'source')
    await vi.waitFor(
      () => {
        const kw = spansFor(view, 'const')
        expect(kw.length).toBeGreaterThan(0)
        expect(getComputedStyle(kw[0]!).color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
      },
      { timeout: 10_000 },
    )
    expect(styleOf(view, 'const').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
    expect(styleOf(view, 'const').backgroundColor).not.toBe(
      TOKEN_CSS_VALUES['--source-code-background'],
    )
    expect(styleOf(view, '42').color).toBe(TOKEN_CSS_VALUES['--syntax-number'])
    expect(view.contentDOM.querySelector('.cm-md-code-block')).toBeNull()

    // Fence marks and info string stay quiet with --source-marker.
    for (const fence of spansFor(view, '```')) {
      expect(getComputedStyle(fence).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    }
    expect(styleOf(view, 'js').color).toBe(TOKEN_CSS_VALUES['--source-marker'])

    // Verify tokenHighlight still emits --syntax-* classes for JS.
    const classes: string[] = []
    highlightTree(syntaxTree(view.state), tokenHighlight, (_from, _to, cls) => classes.push(cls))
    expect(classes).toContain(tokenHighlight.style([t.keyword]))
  })

  it('splits link and image labels (--source-link-text, un-underlined) from URLs and autolinks (--source-link-url, underlined)', () => {
    const view = openPane(SAMPLE, 'source')
    for (const label of ['label text', 'alt text']) {
      const s = styleOf(view, label)
      expect(s.color, label).toBe(TOKEN_CSS_VALUES['--source-link-text'])
      expect(s.textDecorationLine, label).toBe('none')
    }
    for (const url of ['https://example.com', 'images/pic.png', 'https://auto.test']) {
      const s = styleOf(view, url)
      expect(s.color, url).toBe(TOKEN_CSS_VALUES['--source-link-url'])
      expect(s.textDecorationLine, url).toContain('underline')
      expect(s.textUnderlineOffset, url).toBe('2px')
    }
  })
})

describe('ISC-1406: Delimiters vs list/task markers vs blockquotes', () => {
  it('dims inline and structural delimiters with --source-marker and no link underline', () => {
    const view = openPane(SAMPLE, 'source')
    for (const delim of [
      '#',
      '##',
      '===',
      '**',
      '__',
      '*',
      '_',
      '~~',
      '`',
      '[',
      ']',
      '(',
      ')',
      '![',
      '<',
      '>',
      '---',
    ]) {
      // Note: '>' appears as QuoteMark on '> quoted line' and as closing LinkMark on '<https://auto.test>'.
      const matches = spansFor(view, delim)
      expect(matches.length, delim).toBeGreaterThan(0)
      if (delim === '>') {
        const linkClose = matches.find((el) => el.classList.contains('cm-src-marker'))
        expect(linkClose, 'autolink >').toBeDefined()
        expect(getComputedStyle(linkClose!).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
        continue
      }
      if (delim === '*') {
        const emMark = matches.find((el) => el.classList.contains('cm-src-marker'))
        expect(emMark, 'emphasis *').toBeDefined()
        expect(getComputedStyle(emMark!).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
        continue
      }
      const s = getComputedStyle(matches[0]!)
      expect(s.color, delim).toBe(TOKEN_CSS_VALUES['--source-marker'])
      expect(s.textDecorationLine, delim).toBe('none')
    }
  })

  it('colors list and task prefixes with --source-list-marker', () => {
    const view = openPane(SAMPLE, 'source')
    for (const prefix of ['-', '+', '1.', '[ ]', '[x]']) {
      const match = spansFor(view, prefix).find((el) => el.classList.contains('cm-src-list-marker'))
      expect(match, prefix).toBeDefined()
      expect(getComputedStyle(match!).color, prefix).toBe(TOKEN_CSS_VALUES['--source-list-marker'])
    }
    const bulletStar = spansFor(view, '*').find((el) => el.classList.contains('cm-src-list-marker'))
    expect(bulletStar).toBeDefined()
    expect(getComputedStyle(bulletStar!).color).toBe(TOKEN_CSS_VALUES['--source-list-marker'])
  })

  it('colors blockquote > and prose with --source-quote italic', () => {
    const view = openPane(SAMPLE, 'source')
    const quoteMark = spansFor(view, '>').find((el) => el.classList.contains('cm-src-quote'))
    expect(quoteMark).toBeDefined()
    expect(getComputedStyle(quoteMark!).color).toBe(TOKEN_CSS_VALUES['--source-quote'])
    expect(getComputedStyle(quoteMark!).fontStyle).toBe('italic')

    const prose = styleOf(view, ' quoted line')
    expect(prose.color).toBe(TOKEN_CSS_VALUES['--source-quote'])
    expect(prose.fontStyle).toBe('italic')
  })
})

describe('ISC-1407: Nested Markdown constructs in Source view', () => {
  it('lets inner inline styles win for color inside headings while keeping heading bold weight', () => {
    const doc = '# Lead **bold** *em* `code` ~~gone~~ [lbl](https://nest.test)\n'
    const view = openPane(doc, 'source')

    const lead = styleOf(view, ' Lead ')
    expect(lead.color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(lead.fontWeight).toBe('650')

    const bold = styleOf(view, 'bold')
    expect(bold.color).toBe(TOKEN_CSS_VALUES['--source-strong'])
    expect(bold.fontWeight).toBe('700')

    const em = styleOf(view, 'em')
    expect(em.color).toBe(TOKEN_CSS_VALUES['--source-emphasis'])
    expect(em.fontStyle).toBe('italic')
    expect(em.fontWeight).toBe('650')

    const code = styleOf(view, 'code')
    expect(code.color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(code.backgroundColor).toBe(TOKEN_CSS_VALUES['--source-code-background'])
    expect(code.fontWeight).toBe('650')

    const gone = styleOf(view, 'gone')
    expect(gone.color).toBe(TOKEN_CSS_VALUES['--source-strikethrough'])
    expect(gone.textDecorationLine).toContain('line-through')
    expect(gone.fontWeight).toBe('650')

    const lbl = styleOf(view, 'lbl')
    expect(lbl.color).toBe(TOKEN_CSS_VALUES['--source-link-text'])
    expect(lbl.textDecorationLine).toBe('none')
    expect(lbl.fontWeight).toBe('650')

    const url = styleOf(view, 'https://nest.test')
    expect(url.color).toBe(TOKEN_CSS_VALUES['--source-link-url'])
    expect(url.textDecorationLine).toContain('underline')
    expect(url.fontWeight).toBe('650')
  })

  it('lets inner inline styles and headings win for color inside blockquotes', () => {
    const doc = [
      '> Quote **qbold** *qem* `qcode` ~~qgone~~ [qlbl](https://q.test)',
      '> ## Sub **sbold**',
    ].join('\n')
    const view = openPane(doc, 'source')

    expect(styleOf(view, ' Quote ').color).toBe(TOKEN_CSS_VALUES['--source-quote'])
    expect(styleOf(view, 'qbold').color).toBe(TOKEN_CSS_VALUES['--source-strong'])
    expect(styleOf(view, 'qem').color).toBe(TOKEN_CSS_VALUES['--source-emphasis'])
    expect(styleOf(view, 'qcode').color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(styleOf(view, 'qcode').backgroundColor).toBe(
      TOKEN_CSS_VALUES['--source-code-background'],
    )
    expect(styleOf(view, 'qgone').color).toBe(TOKEN_CSS_VALUES['--source-strikethrough'])
    expect(styleOf(view, 'qlbl').color).toBe(TOKEN_CSS_VALUES['--source-link-text'])
    expect(styleOf(view, 'qlbl').textDecorationLine).toBe('none')
    expect(styleOf(view, 'https://q.test').color).toBe(TOKEN_CSS_VALUES['--source-link-url'])
    expect(styleOf(view, 'https://q.test').textDecorationLine).toContain('underline')

    const sub = styleOf(view, ' Sub ')
    expect(sub.color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(sub.fontWeight).toBe('650')
    expect(styleOf(view, 'sbold').color).toBe(TOKEN_CSS_VALUES['--source-strong'])
    expect(styleOf(view, 'sbold').fontWeight).toBe('700')
  })
})

describe('ISC-1408: GFM tables in Source view', () => {
  const TABLE_DOC = [
    '| Name | **Bold** | `Code` | [Link](https://tbl.test) |',
    '| :--- | :---: | ---: | --- |',
    '| Alice | *ital* | `bcode` | [burl](https://row.test) |',
  ].join('\n')

  it('styles header cell text with --source-heading bold and keeps nested inline colors', () => {
    const view = openPane(TABLE_DOC, 'source')

    const headerText = styleOf(view, ' Name ')
    expect(headerText.color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(headerText.fontWeight).toBe('650')
    expect(headerText.backgroundColor).not.toBe(TOKEN_CSS_VALUES['--source-code-background'])

    const hBold = styleOf(view, 'Bold')
    expect(hBold.color).toBe(TOKEN_CSS_VALUES['--source-strong'])
    expect(hBold.fontWeight).toBe('700')

    const hCode = styleOf(view, 'Code')
    expect(hCode.color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(hCode.backgroundColor).toBe(TOKEN_CSS_VALUES['--source-code-background'])
    expect(hCode.fontWeight).toBe('650')

    const hLink = styleOf(view, 'Link')
    expect(hLink.color).toBe(TOKEN_CSS_VALUES['--source-link-text'])
    expect(hLink.fontWeight).toBe('650')

    const hUrl = styleOf(view, 'https://tbl.test')
    expect(hUrl.color).toBe(TOKEN_CSS_VALUES['--source-link-url'])
    expect(hUrl.textDecorationLine).toContain('underline')
    expect(hUrl.fontWeight).toBe('650')
  })

  it('dims all pipes in header and body rows and the delimiter row with --source-marker on a flat background', () => {
    const view = openPane(TABLE_DOC, 'source')

    const pipes = spansFor(view, '|')
    // 5 pipes on header row + 5 pipes on body row = 10 individual pipe delimiters
    expect(pipes).toHaveLength(10)
    for (const pipe of pipes) {
      const s = getComputedStyle(pipe)
      expect(s.color).toBe(TOKEN_CSS_VALUES['--source-marker'])
      expect(s.color).not.toBe(TOKEN_CSS_VALUES['--source-heading'])
      expect(s.backgroundColor).not.toBe(TOKEN_CSS_VALUES['--source-code-background'])
    }

    const delimRow = styleOf(view, '| :--- | :---: | ---: | --- |')
    expect(delimRow.color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    expect(delimRow.backgroundColor).not.toBe(TOKEN_CSS_VALUES['--source-code-background'])
  })

  it('leaves body cell text at foreground on a flat background while highlighting inline constructs', () => {
    const view = openPane(TABLE_DOC, 'source')

    const bodyCell = spanFor(view, ' Alice ')
    expect(bodyCell.className).not.toContain('cm-src-')
    const bodyStyle = getComputedStyle(bodyCell)
    expect(bodyStyle.color).not.toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(bodyStyle.color).not.toBe(TOKEN_CSS_VALUES['--source-marker'])
    expect(bodyStyle.backgroundColor).not.toBe(TOKEN_CSS_VALUES['--source-code-background'])

    const bodyItalic = styleOf(view, 'ital')
    expect(bodyItalic.color).toBe(TOKEN_CSS_VALUES['--source-emphasis'])
    expect(bodyItalic.fontStyle).toBe('italic')

    const bodyCode = styleOf(view, 'bcode')
    expect(bodyCode.color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(bodyCode.backgroundColor).toBe(TOKEN_CSS_VALUES['--source-code-background'])

    const bodyLink = styleOf(view, 'burl')
    expect(bodyLink.color).toBe(TOKEN_CSS_VALUES['--source-link-text'])
    expect(styleOf(view, 'https://row.test').color).toBe(TOKEN_CSS_VALUES['--source-link-url'])
  })
})

describe('ISC-1409: Math in Source view', () => {
  const MATH_DOC = [
    'Inline $x^2 + y^2$ math.',
    '',
    '$$a^2 + b^2$$',
    '',
    '$$',
    '\\int_0^1 x\\,dx',
    '$$',
    '',
    '```math',
    'E = mc^2',
    '```',
    '',
    '~~~math',
    'u + v',
    '~~~',
  ].join('\n')

  it('colors inline, one-line, multi-line and fenced math bodies with --source-code on a flat background and marks/info with --source-marker', () => {
    const view = openPane(MATH_DOC, 'source')

    for (const formula of ['x^2 + y^2', 'a^2 + b^2', '\\int_0^1 x\\,dx', 'E = mc^2', 'u + v']) {
      const s = styleOf(view, formula)
      expect(s.color, formula).toBe(TOKEN_CSS_VALUES['--source-code'])
      expect(s.backgroundColor, formula).not.toBe(TOKEN_CSS_VALUES['--source-code-background'])
    }

    for (const dollar of spansFor(view, '$')) {
      expect(getComputedStyle(dollar).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    }
    for (const dbl of spansFor(view, '$$')) {
      expect(getComputedStyle(dbl).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    }
    for (const fence of [...spansFor(view, '```'), ...spansFor(view, '~~~')]) {
      expect(getComputedStyle(fence).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    }
    for (const info of spansFor(view, 'math')) {
      expect(getComputedStyle(info).color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    }
  })

  it('checks source-code against background in CONTRAST_PAIRS', () => {
    expect(CONTRAST_PAIRS).toContainEqual(['source-code', 'background', 4.5])
  })

  it('does not bleed into Live Preview or Reading view even when editor.math is off', () => {
    installTokenVars()
    applySettingsText('{"editor": {"math": false}}')
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    editor.show(readyFollower(openDoc(MATH_DOC)), false, false, 'live')
    const view = editor.view
    if (view === undefined) throw new Error('missing view')
    forceParsing(view, view.state.doc.length, 5000)

    expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(false)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)

    editor.setView('reading')
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)

    editor.setView('source')
    expect(styleOf(view, 'x^2 + y^2').color).toBe(TOKEN_CSS_VALUES['--source-code'])

    editor.setView('live')
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
  })
})

describe('ISC-1410: Inline HTML tags, block HTML and comments in Source view', () => {
  const HTML_DOC = [
    'Press <kbd>Ctrl</kbd> and <mark>hi</mark> or <img src="a.png" width="120" />.',
    '',
    "Inline <span data-mode='raw' data-n=42>ok</span> and <!-- inline note -->.",
    '',
    '# Heading <kbd>Esc</kbd>',
    '',
    '<div align="center">',
    '  <!-- inner comment -->',
    '  <p>Block body</p>',
    '</div>',
    '',
    '<!--',
    'multi-line comment',
    '-->',
  ].join('\n')

  it('highlights inline HTML tags, attributes, values, punctuation and comments with --syntax-* tokens', () => {
    const view = openPane(HTML_DOC, 'source')

    for (const tag of ['kbd', 'mark', 'img', 'span', 'div', 'p']) {
      const hits = spansFor(view, tag)
      expect(hits.length, tag).toBeGreaterThan(0)
      for (const el of hits) {
        expect(getComputedStyle(el).color, tag).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
      }
    }

    for (const attr of ['src', 'width', 'data-mode', 'data-n', 'align']) {
      const s = styleOf(view, attr)
      expect(s.color, attr).toBe(TOKEN_CSS_VALUES['--syntax-type'])
    }

    for (const val of ['"a.png"', '"120"', "'raw'", '42', '"center"']) {
      const s = styleOf(view, val)
      expect(s.color, val).toBe(TOKEN_CSS_VALUES['--syntax-string'])
    }

    for (const punct of ['<', '>', '</', '/>', '=']) {
      const hits = spansFor(view, punct)
      expect(hits.length, punct).toBeGreaterThan(0)
      for (const el of hits) {
        expect(getComputedStyle(el).color, punct).toBe(TOKEN_CSS_VALUES['--syntax-punctuation'])
      }
    }

    for (const comment of ['<!-- inline note -->', '  <!-- inner comment -->']) {
      const el = spansFor(view, comment.trim())[0]
      expect(el, comment).toBeDefined()
      const s = getComputedStyle(el!)
      expect(s.color, comment).toBe(TOKEN_CSS_VALUES['--syntax-comment'])
      expect(s.fontStyle, comment).toBe('italic')
    }

    const blockComment = styleOf(view, '<!--')
    expect(blockComment.color).toBe(TOKEN_CSS_VALUES['--syntax-comment'])
    expect(blockComment.fontStyle).toBe('italic')
  })

  it('keeps inner HTML colors inside headings and leaves plain inner text uncolored', () => {
    const view = openPane(HTML_DOC, 'source')
    const escHeading = spansFor(view, 'kbd').find((el) =>
      el.closest('.cm-line')?.textContent?.includes('# Heading'),
    )
    expect(escHeading).toBeDefined()
    expect(getComputedStyle(escHeading!).color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])

    const ctrlEl = spanFor(view, 'Ctrl')
    expect(ctrlEl.classList.contains('cm-src-html-tag')).toBe(false)
    expect(ctrlEl.classList.contains('cm-src-html-attr-name')).toBe(false)
    expect(ctrlEl.classList.contains('cm-src-html-attr-value')).toBe(false)
    expect(ctrlEl.classList.contains('cm-src-html-punctuation')).toBe(false)
  })

  it('does not bleed HTML or table cm-src-* classes into Live Preview or Reading view', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    editor.show(readyFollower(openDoc(HTML_DOC)), false, false, 'live')
    const view = editor.view
    if (view === undefined) throw new Error('missing view')
    forceParsing(view, view.state.doc.length, 5000)

    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    editor.setView('reading')
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
  })
})

describe('ISC-1411: YAML frontmatter in Source view', () => {
  it('styles valid YAML frontmatter quietly in --source-marker normal weight/style and neutralizes false Setext headings', () => {
    const doc = [
      '---',
      'title: My Note',
      '---',
      '',
      '# Real Heading',
      '',
      'Later Setext',
      '---',
    ].join('\n')
    const view = openPane(doc, 'source')

    const titleEl = spanFor(view, 'title: My Note')
    const titleStyle = getComputedStyle(titleEl)
    expect(titleStyle.color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    expect(titleStyle.fontWeight).toMatch(/^(normal|400)$/)
    expect(titleStyle.fontStyle).toBe('normal')
    expect(titleStyle.textDecorationLine).toBe('none')
    expect(titleStyle.backgroundColor).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)

    // Both frontmatter fences and real headings after frontmatter behave properly.
    const realHeading = styleOf(view, ' Real Heading')
    expect(realHeading.color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(realHeading.fontWeight).toBe('650')

    // A Setext heading later in the document stays normal Markdown heading.
    const laterSetext = styleOf(view, 'Later Setext')
    expect(laterSetext.color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(laterSetext.fontWeight).toBe('650')
  })

  it('supports ... closing fence and neutralizes incidental Markdown inside frontmatter', () => {
    const doc = [
      '---',
      'note: **bold** *em* `code` [lbl](https://fm.test)',
      '...',
      '',
      'After',
    ].join('\n')
    const view = openPane(doc, 'source')

    for (const tokenText of ['bold', 'em', 'code', 'lbl', 'https://fm.test', '...']) {
      const s = styleOf(view, tokenText)
      expect(s.color, tokenText).toBe(TOKEN_CSS_VALUES['--source-marker'])
      expect(s.fontWeight, tokenText).toMatch(/^(normal|400)$/)
      expect(s.fontStyle, tokenText).toBe('normal')
      expect(s.textDecorationLine, tokenText).toBe('none')
      expect(s.backgroundColor, tokenText).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)
    }
  })

  it('does not treat unclosed --- as frontmatter and updates live when closing --- is typed or deleted', () => {
    const doc = '---\ntitle: Unclosed\n\n# Real\n'
    const view = openPane(doc, 'source')

    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(0)
    expect(styleOf(view, ' Real').color).toBe(TOKEN_CSS_VALUES['--source-heading'])

    // Insert a closing --- on line 3.
    const insertAt = '---\ntitle: Unclosed\n'.length
    view.dispatch({ changes: { from: insertAt, insert: '---' } })
    forceParsing(view, view.state.doc.length, 5000)

    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(3)
    const titleDuring = styleOf(view, 'title: Unclosed')
    expect(titleDuring.color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    expect(titleDuring.fontWeight).toMatch(/^(normal|400)$/)

    // Delete the closing --- again.
    view.dispatch({ changes: { from: insertAt, to: insertAt + 3 } })
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(0)
  })

  it('does not treat a block exceeding 200 lines as frontmatter', () => {
    const lines = ['---', ...Array.from({ length: 199 }, (_, i) => `k${String(i)}: v`), '---']
    const view = openPane(lines.join('\n'), 'source')
    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(0)
  })
})

describe('ISC-1413: live editor.coloredMarkdownSource toggle in Source view', () => {
  const TOGGLE_DOC = [
    '---',
    'title: Note',
    '---',
    '',
    '# Heading',
    '',
    'Text **strong** *italic* ~~strike~~ `inline` [lbl](https://example.com) <kbd>Esc</kbd> $x$.',
    '',
    '> quoted line',
    '',
    '- list item',
  ].join('\n')

  it('reverts immediately to minimal monochrome Source highlighting and restores --source-* colors without losing caret, selection or undo history', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    const doc = openDoc(TOGGLE_DOC)
    const follower = doc.followerFor('main')
    editor.show(follower, false, false, 'source')
    const view = editor.view
    if (view === undefined) throw new Error('pane view did not mount')
    forceParsing(view, view.state.doc.length, 5000)

    // Make an edit and establish a non-empty selection so undo history & selection are tested.
    const headingEnd = view.state.doc.toString().indexOf('# Heading') + '# Heading'.length
    view.dispatch({ changes: { from: headingEnd, insert: '!' } })
    const selStart = view.state.doc.toString().indexOf('strong')
    const selEnd = selStart + 'strong'.length
    view.dispatch({ selection: EditorSelection.single(selStart, selEnd) })
    forceParsing(view, view.state.doc.length, 5000)
    expect(doc.canUndo()).toBe(true)

    // Initially colored.
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(3)
    expect(styleOf(view, ' Heading!').color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(styleOf(view, 'inline').backgroundColor).toBe(
      TOKEN_CSS_VALUES['--source-code-background'],
    )
    expect(styleOf(view, 'kbd').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])

    // Toggle off live -> immediate monochrome Source view, zero cm-src-* spans, preserved caret/undo.
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    expect(settings.editor.coloredMarkdownSource).toBe(false)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(0)
    expect(styleOf(view, ' Heading!').color).toBe(TOKEN_CSS_VALUES['--foreground'])
    expect(styleOf(view, ' Heading!').fontWeight).toBe('650')
    expect(styleOf(view, '#').color).toBe(TOKEN_CSS_VALUES['--syntax-marker'])
    expect(styleOf(view, 'strong').color).toBe(TOKEN_CSS_VALUES['--foreground'])
    expect(styleOf(view, 'strong').fontWeight).toBe('700')
    expect(styleOf(view, 'italic').color).toBe(TOKEN_CSS_VALUES['--foreground'])
    expect(styleOf(view, 'italic').fontStyle).toBe('italic')
    expect(styleOf(view, 'inline').backgroundColor).toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)
    expect(styleOf(view, 'https://example.com').color).toBe(TOKEN_CSS_VALUES['--foreground'])
    expect(styleOf(view, 'https://example.com').textDecorationLine).toContain('underline')
    expect(styleOf(view, ' quoted line').color).toBe(TOKEN_CSS_VALUES['--syntax-quote'])
    expect(view.state.selection.main.anchor).toBe(selStart)
    expect(view.state.selection.main.head).toBe(selEnd)
    expect(doc.canUndo()).toBe(true)

    // Toggle back on live -> restores all --source-* colors & secondary constructs, preserving caret/undo.
    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    expect(settings.editor.coloredMarkdownSource).toBe(true)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(view.contentDOM.querySelectorAll('.cm-src-frontmatter')).toHaveLength(3)
    expect(styleOf(view, ' Heading!').color).toBe(TOKEN_CSS_VALUES['--source-heading'])
    expect(styleOf(view, 'strong').color).toBe(TOKEN_CSS_VALUES['--source-strong'])
    expect(styleOf(view, 'italic').color).toBe(TOKEN_CSS_VALUES['--source-emphasis'])
    expect(styleOf(view, 'inline').color).toBe(TOKEN_CSS_VALUES['--source-code'])
    expect(styleOf(view, 'inline').backgroundColor).toBe(
      TOKEN_CSS_VALUES['--source-code-background'],
    )
    expect(styleOf(view, 'https://example.com').color).toBe(TOKEN_CSS_VALUES['--source-link-url'])
    expect(styleOf(view, ' quoted line').color).toBe(TOKEN_CSS_VALUES['--source-quote'])
    expect(styleOf(view, 'title: Note').color).toBe(TOKEN_CSS_VALUES['--source-marker'])
    expect(styleOf(view, 'kbd').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
    expect(view.state.selection.main.anchor).toBe(selStart)
    expect(view.state.selection.main.head).toBe(selEnd)
    expect(doc.canUndo()).toBe(true)
    expect(follower.undo()).toBe(true)
    expect(view.state.doc.toString()).toBe(TOGGLE_DOC)
  })

  it('honors editor.coloredMarkdownSource when toggled while in Live Preview and then switched to Source view', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    editor.show(readyFollower(openDoc(TOGGLE_DOC)), false, false, 'live')
    const view = editor.view
    if (view === undefined) throw new Error('pane view did not mount')
    forceParsing(view, view.state.doc.length, 5000)

    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    editor.setView('source')
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    expect(styleOf(view, ' Heading').color).toBe(TOKEN_CSS_VALUES['--foreground'])

    editor.setView('live')
    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    editor.setView('source')
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(styleOf(view, ' Heading').color).toBe(TOKEN_CSS_VALUES['--source-heading'])
  })

  it('syncs a parked Source tab when switched back after toggling the setting', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    const followerA = openDoc(TOGGLE_DOC).followerFor('tab-a')
    const followerB = openDoc('# Tab B').followerFor('tab-b')

    editor.show(followerA, false, false, 'source')
    const view = editor.view
    if (view === undefined) throw new Error('pane view did not mount')
    forceParsing(view, view.state.doc.length, 5000)
    expect(styleOf(view, ' Heading').color).toBe(TOKEN_CSS_VALUES['--source-heading'])

    // Park tab A while tab B is shown, toggle off, then switch back to tab A.
    editor.show(followerB, false, false, 'source')
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    editor.show(followerA, false, false, 'source')
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    expect(styleOf(view, ' Heading').color).toBe(TOKEN_CSS_VALUES['--foreground'])

    // Park tab A while off, toggle back on, then switch back to tab A.
    editor.show(followerB, false, false, 'source')
    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    editor.show(followerA, false, false, 'source')
    forceParsing(view, view.state.doc.length, 5000)
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(styleOf(view, ' Heading').color).toBe(TOKEN_CSS_VALUES['--source-heading'])
  })
})

describe('ISC-1414: large files above the size cutoff (parser: false)', () => {
  it('keeps an unparsed large Markdown tab plain text across toggles and applies configured Source highlighting once parsing is enabled', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)

    const doc = openDoc(SAMPLE, { parser: false })
    const follower = doc.followerFor('main')
    editor.show(follower, false, false, 'source')
    const view = editor.view
    if (view === undefined) throw new Error('pane view did not mount')

    const expectPlain = (): void => {
      expect(view.dom.classList.contains(SOURCE_MODE_CLASS)).toBe(true)
      expect(syntaxTree(view.state).length).toBe(0)
      expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
      expect(styleOf(view, '# Heading One').color).toBe(TOKEN_CSS_VALUES['--foreground'])
    }

    expectPlain()
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    expectPlain()
    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    expectPlain()

    // Enable parsing on the tab and view in Source mode while setting is on.
    follower.reconfigure(doc.parsing(true))
    const toSource = previewEffect(follower.state, false)
    if (toSource !== null) follower.reconfigure(toSource)
    forceParsing(view, view.state.doc.length, 5000)

    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(styleOf(view, ' Heading One').color).toBe(TOKEN_CSS_VALUES['--source-heading'])

    // Live toggle continues to work after parsing is enabled.
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    expect(styleOf(view, ' Heading One').color).toBe(TOKEN_CSS_VALUES['--foreground'])
  })

  it('starts in minimal monochrome Source highlighting if parsing is enabled while editor.coloredMarkdownSource is false', () => {
    installTokenVars()
    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)

    const doc = openDoc(SAMPLE, { parser: false })
    const follower = doc.followerFor('main')
    editor.show(follower, false, false, 'source')
    const view = editor.view
    if (view === undefined) throw new Error('pane view did not mount')

    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')
    expect(syntaxTree(view.state).length).toBe(0)
    expect(styleOf(view, '# Heading One').color).toBe(TOKEN_CSS_VALUES['--foreground'])

    follower.reconfigure(doc.parsing(true))
    const toSource = previewEffect(follower.state, false)
    if (toSource !== null) follower.reconfigure(toSource)
    forceParsing(view, view.state.doc.length, 5000)

    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    expect(styleOf(view, ' Heading One').color).toBe(TOKEN_CSS_VALUES['--foreground'])

    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]').length).toBeGreaterThan(10)
    expect(styleOf(view, ' Heading One').color).toBe(TOKEN_CSS_VALUES['--source-heading'])
  })
})

describe('ISC-1421: uncolored Source suppresses fenced code, HTML and task marker colors', () => {
  const CODE_DOC = [
    '# Title',
    '',
    '```ts',
    'const count: number = 42',
    'function greet() { return "hi" }',
    '// comment',
    '```',
    '',
    'Press <kbd>Ctrl</kbd> on `- [x]`:',
    '',
    '- [x] done task',
    '- [ ] open task',
  ].join('\n')

  it('draws zero --syntax-* or --source-* colors on fenced TypeScript code, HTML tags or task markers in uncolored Source view', async () => {
    installTokenVars()
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')

    const parent = document.createElement('div')
    document.body.append(parent)
    const editor = new PaneEditor(parent)
    panes.push(editor)
    editor.show(openDoc(CODE_DOC).followerFor('main'), false, false, 'source')
    const view = editor.view
    if (view === undefined) throw new Error('missing view')

    // Wait for the TypeScript code block parser to finish loading so any syntax color would appear if mounted.
    await vi.waitFor(
      () => {
        forceParsing(view, view.state.doc.length, 5000)
        expect(syntaxTree(view.state).resolveInner(CODE_DOC.indexOf('const') + 1, 1).name).toBe(
          'const',
        )
      },
      { timeout: 10_000 },
    )

    expect(view.contentDOM.querySelectorAll('[class*="cm-src-"]')).toHaveLength(0)
    const colorOfSubstring = (needle: string): string => {
      const walker = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT)
      let node: Node | null
      while ((node = walker.nextNode()) !== null) {
        if (node.textContent?.includes(needle) === true && node.parentElement !== null) {
          return getComputedStyle(node.parentElement).color
        }
      }
      throw new Error(`No text node containing ${JSON.stringify(needle)}`)
    }
    const tsCodeLine = [...view.contentDOM.querySelectorAll('.cm-line')].find((el) =>
      el.textContent?.includes('const count: number = 42'),
    )
    expect(tsCodeLine).toBeDefined()
    expect(tsCodeLine?.querySelectorAll('span')).toHaveLength(0)
    for (const token of [
      'const',
      'number',
      '42',
      'greet',
      '"hi"',
      '// comment',
      'kbd',
      '[x]',
      '[ ]',
    ]) {
      expect(
        spansFor(view, token).filter((el) => el.tagName === 'SPAN'),
        token,
      ).toHaveLength(0)
      expect(colorOfSubstring(token), token).toBe(TOKEN_CSS_VALUES['--foreground'])
    }

    // Switching to Live Preview or Reading view still renders the fenced TS block with --syntax-* colors.
    editor.setView('live')
    forceParsing(view, view.state.doc.length, 5000)
    expect(styleOf(view, 'const').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
    expect(styleOf(view, '42').color).toBe(TOKEN_CSS_VALUES['--syntax-number'])
    expect(styleOf(view, '"hi"').color).toBe(TOKEN_CSS_VALUES['--syntax-string'])

    editor.setView('reading')
    forceParsing(view, view.state.doc.length, 5000)
    expect(styleOf(view, 'const').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])

    // Back to Source view with the setting off -> uncolored again; toggling on restores full colors.
    editor.setView('source')
    expect(spansFor(view, 'const')).toHaveLength(0)
    expect(colorOfSubstring('const')).toBe(TOKEN_CSS_VALUES['--foreground'])
    applySettingsText('{"editor": {"coloredMarkdownSource": true}}')
    expect(styleOf(view, 'const').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
    expect(styleOf(view, '[x]').color).toBe(TOKEN_CSS_VALUES['--source-list-marker'])
    expect(styleOf(view, 'kbd').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
  })

  it('keeps standalone .ts tabs colored with --syntax-* even while editor.coloredMarkdownSource is false', async () => {
    installTokenVars()
    applySettingsText('{"editor": {"coloredMarkdownSource": false}}')

    const codeParent = document.createElement('div')
    document.body.append(codeParent)
    const state = createFollowerState({
      doc: openDoc('const count: number = 42\nconst s = "hi"').master.doc,
      parser: false,
      extensions: [sourceLanguage('sample.ts')],
    })
    const codeView = createView(codeParent, state)
    views.push(codeView)

    await vi.waitFor(
      () => {
        expect(styleOf(codeView, 'const').color).toBe(TOKEN_CSS_VALUES['--syntax-keyword'])
      },
      { timeout: 10_000 },
    )
    expect(styleOf(codeView, '42').color).toBe(TOKEN_CSS_VALUES['--syntax-number'])
    expect(styleOf(codeView, '"hi"').color).toBe(TOKEN_CSS_VALUES['--syntax-string'])
  })
})
