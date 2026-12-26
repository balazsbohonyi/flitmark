// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { createState } from '@/editor/create'
import { toggleBlockquote, toggleBulletList, toggleNumberedList, toggleTask } from '@/editor/format'

function parse(marked: string): { doc: string; anchor: number; head: number } {
  const caret = marked.indexOf('|')
  if (caret !== -1) return { doc: marked.replace('|', ''), anchor: caret, head: caret }
  const from = marked.indexOf('[[')
  const to = marked.indexOf(']]') - 2
  return { doc: marked.replace('[[', '').replace(']]', ''), anchor: from, head: to }
}

function show(state: EditorState): string {
  const { from, to } = state.selection.main
  const doc = state.doc.toString()
  if (from === to) return doc.slice(0, from) + '|' + doc.slice(from)
  return doc.slice(0, from) + '[[' + doc.slice(from, to) + ']]' + doc.slice(to)
}

function apply(marked: string, run: (state: EditorState) => ReturnType<typeof toggleTask>): string {
  const { doc, anchor, head } = parse(marked)
  const state = createState(doc).update({ selection: EditorSelection.single(anchor, head) }).state
  ensureSyntaxTree(state, state.doc.length, 5000)
  const spec = run(state)
  return spec === null ? show(state) : show(state.update(spec).state)
}

describe('toggleTask (ISC-1705)', () => {
  it('flips unchecked and checked tasks as a 1-byte edit', () => {
    const state = createState('- [ ] Ship it').update({
      selection: EditorSelection.cursor(8),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    const spec = toggleTask(state)
    expect(spec).not.toBeNull()
    const tr = state.update(spec!)
    const edits: { from: number; to: number; inserted: string }[] = []
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      edits.push({ from: fromA, to: toA, inserted: inserted.toString() })
    })
    expect(edits).toEqual([{ from: 3, to: 4, inserted: 'x' }])
    expect(tr.state.doc.toString()).toBe('- [x] Ship it')

    expect(apply('- [x] Sh|ip it', toggleTask)).toBe('- [ ] Sh|ip it')
    expect(apply('- [X] Sh|ip it', toggleTask)).toBe('- [ ] Sh|ip it')
    expect(apply('  1. [ ] ne|sted', toggleTask)).toBe('  1. [x] ne|sted')
    expect(apply('> - [ ] qu|oted', toggleTask)).toBe('> - [x] qu|oted')
  })

  it('adds [ ] to plain list items and prepends - [ ] to plain lines', () => {
    expect(apply('- it|em', toggleTask)).toBe('- [ ] it|em')
    expect(apply('* it|em', toggleTask)).toBe('* [ ] it|em')
    expect(apply('1. it|em', toggleTask)).toBe('1. [ ] it|em')
    expect(apply('Pl|ain line', toggleTask)).toBe('- [ ] Pl|ain line')
    expect(apply('  Ind|ented', toggleTask)).toBe('  - [ ] Ind|ented')
    expect(apply('> Qu|oted', toggleTask)).toBe('> - [ ] Qu|oted')
    expect(apply('|', toggleTask)).toBe('- [ ] |')
  })

  it('works across multi-line selections and skips blank lines inside them', () => {
    expect(apply('[[One\n\nTwo]]', toggleTask)).toBe('- [ ] [[One\n\n- [ ] Two]]')
    expect(apply('[[- [ ] One\n- [ ] Two]]', toggleTask)).toBe('[[- [x] One\n- [x] Two]]')
  })
})

describe('toggleBulletList, toggleNumberedList and toggleBlockquote (ISC-1706)', () => {
  it('toggles bullet lists on, converts numbered/task markers, and toggles off', () => {
    const on = apply('[[One\nTwo]]', toggleBulletList)
    expect(on).toBe('- [[One\n- Two]]')
    expect(apply(on, toggleBulletList)).toBe('[[One\nTwo]]')

    expect(apply('1. [[One\n2. Two]]', toggleBulletList)).toBe('- [[One\n- Two]]')
    expect(apply('- [ ] On|e', toggleBulletList)).toBe('- On|e')
    expect(apply('|', toggleBulletList)).toBe('- |')
    expect(apply('- |', toggleBulletList)).toBe('|')
  })

  it('toggles numbered lists on sequentially, converts bullets/tasks, and toggles off', () => {
    const on = apply('[[One\nTwo\nThree]]', toggleNumberedList)
    expect(on).toBe('1. [[One\n2. Two\n3. Three]]')
    expect(apply(on, toggleNumberedList)).toBe('[[One\nTwo\nThree]]')

    expect(apply('[[- One\n- Two]]', toggleNumberedList)).toBe('[[1. One\n2. Two]]')
    expect(apply('- [ ] On|e', toggleNumberedList)).toBe('1. On|e')
    expect(apply('|', toggleNumberedList)).toBe('1. |')
    expect(apply('1. |', toggleNumberedList)).toBe('|')
  })

  it('toggles blockquotes on and off', () => {
    const on = apply('[[One\nTwo]]', toggleBlockquote)
    expect(on).toBe('> [[One\n> Two]]')
    expect(apply(on, toggleBlockquote)).toBe('[[One\nTwo]]')
    expect(apply('|', toggleBlockquote)).toBe('> |')
    expect(apply('> |', toggleBlockquote)).toBe('|')
  })
})

describe('code block, read-only and single-step undo guards (ISC-1707)', () => {
  it.each([
    ['toggleTask', toggleTask],
    ['toggleBulletList', toggleBulletList],
    ['toggleNumberedList', toggleNumberedList],
    ['toggleBlockquote', toggleBlockquote],
  ])('%s leaves code blocks and read-only views untouched and undoes in one step', (_name, fn) => {
    expect(apply('```\nco|de\n```', fn)).toBe('```\nco|de\n```')
    expect(apply('    in|dented code', fn)).toBe('    in|dented code')

    const locked = createState('Plain line', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.cursor(3),
    }).state
    expect(fn(locked)).toBeNull()

    let state = createState('One\nTwo').update({ selection: EditorSelection.single(0, 7) }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    const spec = fn(state)
    expect(spec).not.toBeNull()
    if (spec !== null) state = state.update(spec).state
    expect(state.doc.toString()).not.toBe('One\nTwo')
    undo({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    expect(state.doc.toString()).toBe('One\nTwo')
  })
})
