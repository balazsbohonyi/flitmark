// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { afterEach, describe, expect, it } from 'vitest'
import { autoCloseFenceSpec } from '@/editor/autoCloseFence'
import { createState } from '@/editor/create'
import { resetSettings, settings } from '@/lib/settings'

function apply(marked: string, math = true): string | null {
  const at = marked.indexOf('|')
  const state = createState(marked.replace('|', '')).update({
    selection: EditorSelection.cursor(at),
  }).state
  ensureSyntaxTree(state, state.doc.length, 5000)
  const spec = autoCloseFenceSpec(state, math)
  if (spec === null) return null
  const next = state.update(spec).state
  const head = next.selection.main.head
  const doc = next.doc.toString()
  return doc.slice(0, head) + '|' + doc.slice(head)
}

afterEach(() => {
  resetSettings()
})

describe('auto-close fenced code and math blocks (ISC-1699 to ISC-1703)', () => {
  it('closes unclosed backtick and tilde fences of length >= 3 with matching fence (ISC-1699)', () => {
    expect(apply('```|')).toBe('```\n|\n```')
    expect(apply('```ts|')).toBe('```ts\n|\n```')
    expect(apply('````md|')).toBe('````md\n|\n````')
    expect(apply('~~~py|')).toBe('~~~py\n|\n~~~')
    expect(apply('~~~~|')).toBe('~~~~\n|\n~~~~')
    expect(apply('```math|')).toBe('```math\n|\n```')
    // Backtick fence info string cannot contain backticks in CommonMark.
    expect(apply('```a`b|')).toBeNull()
  })

  it('closes unclosed $$ blocks when editor.math is on and skips when off (ISC-1700)', () => {
    expect(apply('$$|', true)).toBe('$$\n|\n$$')
    expect(apply('$$|', false)).toBeNull()
    expect(apply('$$x^2$$|', true)).toBeNull()
    settings.editor.math = false
    const state = createState('$$').update({ selection: EditorSelection.cursor(2) }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    expect(autoCloseFenceSpec(state)).toBeNull()
  })

  it('preserves quote prefixes and list indentation (ISC-1701)', () => {
    expect(apply('> ```ts|')).toBe('> ```ts\n> |\n> ```')
    expect(apply('> > ~~~|')).toBe('> > ~~~\n> > |\n> > ~~~')
    expect(apply('> $$|')).toBe('> $$\n> |\n> $$')
    expect(apply('- item\n  ```js|')).toBe('- item\n  ```js\n  |\n  ```')
    expect(apply('- ```js|')).toBe('- ```js\n  |\n  ```')
  })

  it('skips already-closed blocks, closing fences, inside code blocks, and read-only views (ISC-1702)', () => {
    // Already closed code block: Enter after opening line must not insert a second fence.
    expect(apply('```ts|\nconst x = 1\n```')).toBeNull()
    // Closing fence line itself.
    expect(apply('```ts\nconst x = 1\n```|')).toBeNull()
    // Fence markers inside a longer fenced code block.
    expect(apply('````md\n```ts|\n````')).toBeNull()
    // Indented code block.
    expect(apply('    ```ts|')).toBeNull()
    // Already closed $$ block (opening and closing lines).
    expect(apply('$$|\nx^2\n$$')).toBeNull()
    expect(apply('$$\nx^2\n$$|')).toBeNull()
    // $$ inside a fenced code block.
    expect(apply('```\n$$|\n```')).toBeNull()
    // Already closed ```math block.
    expect(apply('```math|\nx^2\n```')).toBeNull()
    // Caret not at end of line.
    expect(apply('```|ts')).toBeNull()
    // Read-only document.
    const locked = createState('```ts', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.cursor(5),
    }).state
    ensureSyntaxTree(locked, locked.doc.length, 5000)
    expect(autoCloseFenceSpec(locked)).toBeNull()
  })

  it('undoes newline and closing fence in one step (ISC-1703)', () => {
    for (const start of ['```ts', '$$']) {
      let state = createState(start).update({
        selection: EditorSelection.cursor(start.length),
      }).state
      ensureSyntaxTree(state, state.doc.length, 5000)
      const spec = autoCloseFenceSpec(state, true)
      expect(spec).not.toBeNull()
      if (spec === null) continue
      state = state.update(spec).state
      expect(state.doc.lines).toBe(3)
      undo({
        state,
        dispatch: (tr) => {
          state = tr.state
        },
      })
      expect(state.doc.toString()).toBe(start)
    }
  })
})
