// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { createState, createView } from '@/editor/create'
import { wrapSelectionSpec } from '@/editor/wrapSelection'
import { resetSettings, settings } from '@/lib/settings'

function typeInto(view: EditorView, text: string): boolean {
  const { from, to } = view.state.selection.main
  for (const handler of view.state.facet(EditorView.inputHandler)) {
    if (
      handler(view, from, to, text, () =>
        view.state.update({
          changes: { from, to, insert: text },
          selection: EditorSelection.cursor(from + text.length),
          userEvent: 'input.type',
        }),
      )
    ) {
      return true
    }
  }
  return false
}

afterEach(() => {
  resetSettings()
})

describe('selection delimiter wrapping (ISC-1689, ISC-1690, ISC-1691)', () => {
  it.each([
    ['*', '*', '*'],
    ['_', '_', '_'],
    ['`', '`', '`'],
    ['~', '~', '~'],
    ['$', '$', '$'],
    ['[', '[', ']'],
  ])('wraps selected text when typing %s and keeps inner text selected', (key, open, close) => {
    const parent = document.createElement('div')
    const view = createView(
      parent,
      createState('Some word here.').update({ selection: EditorSelection.single(5, 9) }).state,
    )
    expect(typeInto(view, key)).toBe(true)
    expect(view.state.doc.toString()).toBe(`Some ${open}word${close} here.`)
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(
      'word',
    )
    view.destroy()
  })

  it('typing * twice makes **text** and typing ~ twice makes ~~text~~, preserving direction', () => {
    const parent = document.createElement('div')
    const view = createView(
      parent,
      createState('Some word here.').update({ selection: EditorSelection.single(9, 5) }).state,
    )
    expect(typeInto(view, '*')).toBe(true)
    expect(typeInto(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('Some **word** here.')
    expect(view.state.selection.main.anchor).toBe(11)
    expect(view.state.selection.main.head).toBe(7)
    view.destroy()

    const view2 = createView(
      parent,
      createState('Some word here.').update({ selection: EditorSelection.single(5, 9) }).state,
    )
    expect(typeInto(view2, '~')).toBe(true)
    expect(typeInto(view2, '~')).toBe(true)
    expect(view2.state.doc.toString()).toBe('Some ~~word~~ here.')
    view2.destroy()
  })

  it('respects editor.math for $ (ISC-1690)', () => {
    const state = createState('Some x+1 here.').update({
      selection: EditorSelection.single(5, 8),
    }).state
    expect(wrapSelectionSpec(state, '$', true)).not.toBeNull()
    expect(wrapSelectionSpec(state, '$', false)).toBeNull()

    settings.editor.math = false
    const parent = document.createElement('div')
    const view = createView(parent, state)
    expect(typeInto(view, '$')).toBe(false)
    view.destroy()
  })

  it('does not trigger inside fenced code, indented code, inline code, plain source or read-only (ISC-1690)', () => {
    const fenced = createState('```ts\nconst x = 1\n```').update({
      selection: EditorSelection.single(12, 13),
    }).state
    expect(wrapSelectionSpec(fenced, '*')).toBeNull()

    const indented = createState('    const x = 1').update({
      selection: EditorSelection.single(4, 9),
    }).state
    expect(wrapSelectionSpec(indented, '*')).toBeNull()

    const insideInline = createState('Use `code` here.').update({
      selection: EditorSelection.single(5, 9),
    }).state
    expect(wrapSelectionSpec(insideInline, '*')).toBeNull()

    // Selecting the entire inline code span (including its backticks) still wraps cleanly.
    const wholeInline = createState('Use `code` here.').update({
      selection: EditorSelection.single(4, 10),
    }).state
    const wrappedInline = wrapSelectionSpec(wholeInline, '*')
    expect(wrappedInline).not.toBeNull()
    if (wrappedInline !== null) {
      expect(wholeInline.update(wrappedInline).state.doc.toString()).toBe('Use *`code`* here.')
    }

    const parent = document.createElement('div')
    const plain = createView(
      parent,
      createState('Some word here.', [], { parser: false }).update({
        selection: EditorSelection.single(5, 9),
      }).state,
    )
    expect(typeInto(plain, '*')).toBe(false)
    plain.destroy()

    const locked = createState('Some word here.', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.single(5, 9),
    }).state
    expect(wrapSelectionSpec(locked, '*')).toBeNull()
  })

  it('does not trigger on empty selection or non-delimiter characters', () => {
    const empty = createState('Some word here.').update({
      selection: EditorSelection.cursor(6),
    }).state
    expect(wrapSelectionSpec(empty, '*')).toBeNull()
    const selected = createState('Some word here.').update({
      selection: EditorSelection.single(5, 9),
    }).state
    expect(wrapSelectionSpec(selected, 'a')).toBeNull()
  })

  it('undoes in one step and leaves bytes outside selection unchanged (ISC-1691)', () => {
    let seed = 42
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const keys = ['*', '_', '`', '~', '$', '['] as const
    const base = 'Alpha beta gamma delta\nEpsilon zeta eta theta'
    for (let i = 0; i < 100; i++) {
      const a = Math.floor(next() * base.length)
      let b = Math.floor(next() * base.length)
      if (a === b) b = Math.min(base.length, a + 1)
      if (a === b) continue
      const from = Math.min(a, b)
      const to = Math.max(a, b)
      const key = keys[i % keys.length] ?? '*'
      let state = createState(base).update({ selection: EditorSelection.single(from, to) }).state
      const spec = wrapSelectionSpec(state, key, true)
      expect(spec).not.toBeNull()
      if (spec === null) continue
      state = state.update(spec).state
      expect(state.doc.sliceString(0, from)).toBe(base.slice(0, from))
      expect(state.doc.sliceString(to + 2)).toBe(base.slice(to))
      expect(state.sliceDoc(state.selection.main.from, state.selection.main.to)).toBe(
        base.slice(from, to),
      )
      undo({
        state,
        dispatch: (tr) => {
          state = tr.state
        },
      })
      expect(state.doc.toString()).toBe(base)
    }
  })
})
