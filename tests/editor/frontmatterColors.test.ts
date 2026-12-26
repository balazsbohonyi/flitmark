// @vitest-environment jsdom
/** The colors of an open frontmatter (issue #49, ISC-1674 to ISC-1676). */
import { Text, type Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { frontmatterEnd } from '@/editor/livePreview/frontmatter'
import { YAML_MAX, yamlSpans } from '@/editor/livePreview/frontmatterColors'
import { readingEffect, readingSlot } from '@/editor/readingView'
import { mountPreview } from '../helpers/blocks'

const views: EditorView[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
})

const SHORT = { key: 'k', string: 's', number: 'n', comment: 'c', punctuation: 'p' } as const

/** Each colored stretch as `kind:text`; the marks are left out unless asked for. */
function read(lines: readonly string[], marks = false): string[] {
  const doc = Text.of(['---', ...lines, '---', '', 'x'])
  const spans = yamlSpans(doc, frontmatterEnd(doc) ?? 0)
  for (const [n, span] of spans.entries()) {
    expect(span.to).toBeGreaterThan(span.from)
    expect(span.from).toBeGreaterThanOrEqual(spans[n - 1]?.to ?? 4)
  }
  return spans
    .filter((span) => marks || span.kind !== 'punctuation')
    .map((span) => `${SHORT[span.kind]}:${doc.sliceString(span.from, span.to)}`)
}

describe('what is a key, a value and a comment (ISC-1674)', () => {
  it.each<[string, string[], string[]]>([
    [
      'the example of the issue',
      ['title: "Release notes"', 'draft: false # until Friday', 'tags:', '  - markdown'],
      [
        'k:title',
        's:"Release notes"',
        'k:draft',
        'n:false',
        'c:# until Friday',
        'k:tags',
        's:markdown',
      ],
    ],
    ['plain text with spaces', ['title: Some long title  '], ['k:title', 's:Some long title']],
    [
      'a colon in a value',
      ['title: Part one: the start', 'url: https://a.b/c#d', 'time: 12:30'],
      ['k:title', 's:Part one: the start', 'k:url', 's:https://a.b/c#d', 'k:time', 's:12:30'],
    ],
    [
      'numbers, dates and constants',
      [
        'a: 1',
        'b: -2.5e3',
        'c: 2026-12-25',
        'd: true',
        'e: ~',
        'f: 1.2.3',
        'g: 2026-12-25 10:00:00',
      ],
      [
        'k:a',
        'n:1',
        'k:b',
        'n:-2.5e3',
        'k:c',
        'n:2026-12-25',
        'k:d',
        'n:true',
        'k:e',
        'n:~',
        'k:f',
        's:1.2.3',
        'k:g',
        'n:2026-12-25 10:00:00',
      ],
    ],
    [
      'quoted keys and escapes',
      [`"a: b": 'it''s # no'`, '"c": "\\" # no" # yes'],
      ['k:"a: b"', "s:'it''s # no'", 'k:"c"', 's:"\\" # no"', 'c:# yes'],
    ],
    [
      'lists and maps on a line',
      ['tags: [a, "b, c", 3]', 'm: {x: 1, "y":2}'],
      ['k:tags', 's:a', 's:"b, c"', 'n:3', 'k:m', 'k:x', 'n:1', 'k:"y"', 'n:2'],
    ],
    [
      'a list over lines',
      ['tags: [', '  a, # one', '  b', ']', 'x: 1'],
      ['k:tags', 's:a', 'c:# one', 's:b', 'k:x', 'n:1'],
    ],
    [
      'maps in a list',
      ['- name: A', '  age: 3', '- - deep'],
      ['k:name', 's:A', 'k:age', 'n:3', 's:deep'],
    ],
    [
      'a text block',
      ['a: |', '  key: no', '', '  # no', 'b: 1'],
      ['k:a', 's:key: no', 's:# no', 'k:b', 'n:1'],
    ],
    [
      'a text block in a list',
      ['- a: >- # c', '    text', '  b: 1', '- |', '  x: y', '- z'],
      ['k:a', 'c:# c', 's:text', 'k:b', 'n:1', 's:x: y', 's:z'],
    ],
    [
      'a quote over lines',
      ['a: "one', '  # two: x', '  three" # c', 'b: 1'],
      ['k:a', 's:"one', 's:# two: x', 's:three"', 'c:# c', 'k:b', 'n:1'],
    ],
    [
      'comments',
      ['# whole line', '  # further in', 'a#b: c#d'],
      ['c:# whole line', 'c:# further in', 'k:a#b', 's:c#d'],
    ],
    ['anchors and tags', ['a: &x 1', 'b: *x', 'c: !!str 2'], ['k:a', 'n:1', 'k:b', 'k:c', 'n:2']],
    [
      'what is not YAML',
      ['no key here', ': x', ']', '{', '"open'],
      ['s:no key here', 's:: x', 's:]', 's:"open'],
    ],
  ])('%s', (_name, lines, want) => {
    expect(read(lines)).toEqual(want)
  })

  it('has its marks apart', () => {
    expect(read(['- a: [1, *b]', 'c: |', '  x'], true)).toEqual([
      'p:-',
      'k:a',
      'p::',
      'p:[',
      'n:1',
      'p:,',
      'p:*b',
      'p:]',
      'k:c',
      'p::',
      'p:|',
      's:x',
    ])
  })

  it('takes any text, in order and in good time', () => {
    const letters = [
      ':',
      ' ',
      '#',
      '"',
      "'",
      '[',
      ']',
      '{',
      '}',
      ',',
      '-',
      '|',
      '>',
      '&',
      '!',
      '?',
      'a',
      '1',
      '\\',
      '\t',
    ]
    let seed = 49
    const next = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 500; round++)
      read(
        Array.from({ length: 4 }, () =>
          Array.from({ length: next(14) }, () => letters[next(letters.length)]).join(''),
        ).filter((line) => !/^---\s*$/.test(line)),
        true,
      )
    for (const letter of letters) {
      const from = performance.now()
      read([`a: ${`${letter} `.repeat(YAML_MAX / 2 - 10)}`], true)
      expect(performance.now() - from).toBeLessThan(500)
    }
    expect(read([`a: ${'x'.repeat(YAML_MAX)}`])).toEqual([])
  })
})

const DOC = '---\ntitle: "A" # c\nn: 1\n---\n\ntext\n'
function mount(caret: number, extensions: Extension = []): EditorView {
  const view = mountPreview(DOC, caret, extensions)
  views.push(view)
  return view
}
const colored = (view: EditorView): string[] =>
  [...view.contentDOM.querySelectorAll('[class*="cm-md-yaml-"]')].map(
    (element) => `${/cm-md-yaml-(\w+)/.exec(element.className)?.[1] ?? ''}:${element.textContent}`,
  )

describe('on the page (ISC-1675)', () => {
  it('colors the open block, follows typing, and leaves the closed row alone', () => {
    const view = mount(6)
    expect(colored(view)).toEqual([
      'key:title',
      'punctuation::',
      'string:"A"',
      'comment:# c',
      'key:n',
      'punctuation::',
      'number:1',
    ])
    const at = DOC.indexOf('1\n---')
    view.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at } })
    expect(colored(view)).toContain('string:x1')
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    expect(colored(view)).toEqual([])
    expect(view.contentDOM.querySelector('.cm-md-frontmatter-row')).not.toBeNull()
  })

  it('stays closed and plain in reading view', () => {
    const view = mount(6, readingSlot())
    view.dispatch({ effects: readingEffect(view.state, true) ?? [] })
    expect(colored(view)).toEqual([])
  })
})
