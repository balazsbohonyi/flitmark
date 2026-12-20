/** ISC-56: horizontal rules render as a line, with their text shown on the caret line. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hidden, lineClasses, rendered, scanAll, stateOf } from '../helpers/preview'

describe('horizontal rules', () => {
  const doc = 'top\n\n---\n\nmiddle\n\n***\n\n___\n\n- - -\n\nend'

  it('gives every rule the rule line style and hides its text', () => {
    const state = stateOf(doc)
    const items = scanAll(state)
    expect(lineClasses(state, items)).toEqual([
      '11: cm-md-hr',
      '3: cm-md-hr',
      '7: cm-md-hr',
      '9: cm-md-hr',
    ])
    expect(rendered(state, items)).toBe('top\n\n\n\nmiddle\n\n\n\n\n\n\n\nend')
  })

  it('shows the text of the rule the caret is on, and only that one', () => {
    const state = stateOf(doc, doc.indexOf('***') + 1)
    expect(rendered(state, scanAll(state))).toBe('top\n\n\n\nmiddle\n\n***\n\n\n\n\n\nend')
  })

  it('shows the text with the caret at either end of the rule line', () => {
    for (const caret of [5, 8]) {
      const state = stateOf('top\n\n---\n\nend', caret)
      expect(hidden(scanAll(state)), `caret at ${String(caret)}`).toEqual([])
    }
  })

  // ISC-1329: the caret line shows the source and no rule line; the other rules keep theirs.
  it('draws no rule line on the line the caret or a selection touches (ISC-1329)', () => {
    for (const rule of ['---', '***', '___', '- - -']) {
      const text = `top\n\n${rule}\n\n${rule}\n\nend`
      const first = text.indexOf(rule)
      for (const [name, state] of [
        ['caret at the start', stateOf(text, first)],
        ['caret inside', stateOf(text, first + 1)],
        ['caret at the end', stateOf(text, first + rule.length)],
        ['a selection across it', stateOf(text, [first - 1, first + rule.length + 1])],
      ] as const) {
        const items = scanAll(state)
        expect(lineClasses(state, items), `${rule}, ${name}`).toEqual([
          '3: cm-md-hr-source',
          '5: cm-md-hr',
        ])
        expect(rendered(state, items), `${rule}, ${name}`).toBe(`top\n\n${rule}\n\n\n\nend`)
      }
    }
  })

  it('draws the rule line again once the caret leaves it (ISC-1329)', () => {
    const text = 'top\n\n---\n\nend'
    const away = stateOf(text, 0)
    expect(lineClasses(away, scanAll(away))).toEqual(['3: cm-md-hr'])
    expect(hidden(scanAll(away))).toEqual([[5, 8]])
    const on = stateOf(text, 6)
    expect(lineClasses(on, scanAll(on))).toEqual(['3: cm-md-hr-source'])
  })

  it('does the same for a rule in a block quote or a list item (ISC-1329)', () => {
    for (const text of ['> before\n>\n> ---\n>\n> after', '- item\n\n  ---\n\n  after']) {
      const at = text.indexOf('---')
      const on = stateOf(text, at + 1)
      const onClasses = lineClasses(on, scanAll(on)).filter((c) => c.includes('cm-md-hr'))
      expect(onClasses, text).toEqual([`3: cm-md-hr-source`])
      const away = stateOf(text, 0)
      expect(
        lineClasses(away, scanAll(away)).filter((c) => c.includes('cm-md-hr')),
        text,
      ).toEqual([`3: cm-md-hr`])
    }
  })

  // ISC-1330: both lines have a 1px bottom border, the source line's transparent, so the boxes match.
  it('gives the source line the same 1px border as the rule, transparent (ISC-1330)', () => {
    const theme = readFileSync(
      join(import.meta.dirname, '../../src/editor/livePreview/theme.ts'),
      'utf8',
    )
    const border = (selector: string): string | undefined =>
      new RegExp(`'${selector.replace('.', '\\.')}': \\{ borderBottom: '([^']*)' \\}`).exec(
        theme,
      )?.[1]
    expect(border('.cm-md-hr')).toBe('1px solid var(--border)')
    expect(border('.cm-md-hr-source')).toBe('1px solid transparent')
  })

  it('does not treat a setext underline as a rule', () => {
    const state = stateOf('Title\n---\n\nend')
    expect(lineClasses(state, scanAll(state)).some((c) => c.endsWith('cm-md-hr'))).toBe(false)
  })

  it('does not treat dashes in text as a rule', () => {
    const state = stateOf('a --- b\n\nend')
    expect(lineClasses(state, scanAll(state))).toEqual([])
  })
})
