// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { createState } from '@/editor/create'
import { nextTableCell, prevTableCell } from '@/editor/tableNav'

function step(
  state: EditorState,
  direction: 'next' | 'prev',
): { state: EditorState; handled: boolean } {
  ensureSyntaxTree(state, state.doc.length, 5000)
  let next = state
  const handled = (direction === 'next' ? nextTableCell : prevTableCell)({
    state,
    dispatch: (tr) => {
      next = tr.state
    },
  })
  return { state: next, handled }
}

function selected(state: EditorState): string {
  const { from, to } = state.selection.main
  return state.doc.sliceString(from, to)
}

describe('table Tab/Shift+Tab navigation (ISC-1711 to ISC-1715)', () => {
  it('traverses header and body cells, skips delimiter row, and selects trimmed cell text (ISC-1711)', () => {
    const doc =
      '| Name | Role | Notes |\n| --- | :---: | ---: |\n| Alice | Admin |  |\n| Bob | User | Active |'
    let state = createState(doc).update({ selection: EditorSelection.cursor(2) }).state
    const visited: string[] = []
    for (let i = 0; i < 8; i++) {
      const res = step(state, 'next')
      expect(res.handled).toBe(true)
      state = res.state
      visited.push(selected(state))
    }
    expect(visited).toEqual(['Role', 'Notes', 'Alice', 'Admin', '', 'Bob', 'User', 'Active'])
    expect(state.doc.toString()).toBe(doc)

    // Stepping backward traverses in exact reverse back to Name.
    const back: string[] = []
    for (let i = 0; i < 8; i++) {
      const res = step(state, 'prev')
      expect(res.handled).toBe(true)
      state = res.state
      back.push(selected(state))
    }
    expect(back).toEqual(['User', 'Bob', '', 'Admin', 'Alice', 'Notes', 'Role', 'Name'])
  })

  it('stops at the last and first cell and consumes the key without modifying bytes (ISC-1712)', () => {
    const doc = '| A | B |\n| - | - |\n| 1 | 2 |'
    const lastPos = doc.lastIndexOf('2')
    const atLast = createState(doc).update({
      selection: EditorSelection.single(lastPos, lastPos + 1),
    }).state
    const resLast = step(atLast, 'next')
    expect(resLast.handled).toBe(true)
    expect(resLast.state.doc.toString()).toBe(doc)
    expect(resLast.state.selection.main).toEqual(atLast.selection.main)

    const firstPos = doc.indexOf('A')
    const atFirst = createState(doc).update({
      selection: EditorSelection.single(firstPos, firstPos + 1),
    }).state
    const resFirst = step(atFirst, 'prev')
    expect(resFirst.handled).toBe(true)
    expect(resFirst.state.doc.toString()).toBe(doc)
    expect(resFirst.state.selection.main).toEqual(atFirst.selection.main)
  })

  it('handles escaped pipes, code pipes, adjacent empty pipes, pipe-less edges, and list-nested tables (ISC-1713)', () => {
    const tricky = '| a \\| b | `c\\|d` || end |\n| --- | --- | --- | --- |\n| x | y | z | w |'
    let state = createState(tricky).update({ selection: EditorSelection.cursor(2) }).state
    const cells: string[] = []
    for (let i = 0; i < 7; i++) {
      state = step(state, 'next').state
      cells.push(selected(state))
    }
    expect(cells).toEqual(['`c\\|d`', '', 'end', 'x', 'y', 'z', 'w'])

    const noOuter = 'One | Two\n--- | ---\nThree | Four'
    let s2 = createState(noOuter).update({ selection: EditorSelection.cursor(0) }).state
    const c2: string[] = []
    for (let i = 0; i < 3; i++) {
      s2 = step(s2, 'next').state
      c2.push(selected(s2))
    }
    expect(c2).toEqual(['Two', 'Three', 'Four'])

    const inList = '- item\n\n  | H1 | H2 |\n  | -- | -- |\n  | V1 | V2 |'
    let s3 = createState(inList).update({
      selection: EditorSelection.cursor(inList.indexOf('H1')),
    }).state
    const c3: string[] = []
    for (let i = 0; i < 3; i++) {
      s3 = step(s3, 'next').state
      c3.push(selected(s3))
    }
    expect(c3).toEqual(['H2', 'V1', 'V2'])
  })

  it('falls through outside tables, in plain source, and in read-only views (ISC-1714)', () => {
    const plain = createState('Just text').update({ selection: EditorSelection.cursor(4) }).state
    expect(step(plain, 'next').handled).toBe(false)
    expect(step(plain, 'prev').handled).toBe(false)

    const list = createState('- a\n- b').update({ selection: EditorSelection.cursor(6) }).state
    expect(step(list, 'next').handled).toBe(false)

    const locked = createState('| A | B |\n| - | - |\n| 1 | 2 |', [
      EditorState.readOnly.of(true),
    ]).update({ selection: EditorSelection.cursor(2) }).state
    expect(step(locked, 'next').handled).toBe(false)
    expect(step(locked, 'prev').handled).toBe(false)
  })

  it('property: 100 random tables traverse forward and back with zero byte mutations (ISC-1715)', () => {
    let seed = 1337
    const nextInt = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return Math.floor((seed / 0x100000000) * max)
    }
    const samples = ['alpha', 'beta', '', 'a \\| b', '`x\\|y`', '42', '  padded  ']
    for (let t = 0; t < 100; t++) {
      const cols = 2 + nextInt(4)
      const bodyRows = 1 + nextInt(4)
      const outer = nextInt(2) === 0
      const makeRow = (vals: string[]) => (outer ? `| ${vals.join(' | ')} |` : vals.join(' | '))
      const header = Array.from({ length: cols }, (_, c) => `H${String(c)}`)
      const delim = Array.from({ length: cols }, () => '---')
      const rows = Array.from({ length: bodyRows }, () =>
        Array.from({ length: cols }, () => samples[nextInt(samples.length)] ?? ''),
      )
      const doc = [makeRow(header), makeRow(delim), ...rows.map(makeRow)].join('\n')
      const expected = [...header, ...rows.flat().map((v) => v.trim())]
      const startOffset = doc.indexOf('H0')
      let state = createState(doc).update({ selection: EditorSelection.cursor(startOffset) }).state
      const fwd = ['H0']
      for (let i = 1; i < expected.length; i++) {
        const r = step(state, 'next')
        expect(r.handled).toBe(true)
        state = r.state
        fwd.push(selected(state))
      }
      expect(fwd).toEqual(expected)
      expect(state.doc.toString()).toBe(doc)

      const rev = [selected(state)]
      for (let i = 1; i < expected.length; i++) {
        const r = step(state, 'prev')
        expect(r.handled).toBe(true)
        state = r.state
        rev.push(selected(state))
      }
      expect(rev.reverse()).toEqual(expected)
      expect(state.doc.toString()).toBe(doc)
    }
  })
})
