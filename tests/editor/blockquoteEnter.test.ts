// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { createState } from '@/editor/create'
import { continueList } from '@/editor/lists'

function pressEnter(marked: string): string {
  const at = marked.indexOf('|')
  let state = createState(marked.replace('|', '')).update({
    selection: EditorSelection.cursor(at),
  }).state
  ensureSyntaxTree(state, state.doc.length, 5000)
  continueList({
    state,
    dispatch: (tr) => {
      state = tr.state
    },
  })
  const head = state.selection.main.head
  const doc = state.doc.toString()
  return doc.slice(0, head) + '|' + doc.slice(head)
}

describe('blockquote Enter exit (ISC-1694 to ISC-1697)', () => {
  it('exits a single-level quote or callout on empty Enter with a blank line after quote text (ISC-1694)', () => {
    expect(pressEnter('> First line.\n> |')).toBe('> First line.\n\n|')
    expect(pressEnter('> First line.\n>|')).toBe('> First line.\n\n|')
    expect(pressEnter('> [!NOTE]\n> Body text.\n> |')).toBe('> [!NOTE]\n> Body text.\n\n|')
    expect(pressEnter('> |')).toBe('|')
    expect(pressEnter('>\n\n> |')).toBe('>\n\n|')
  })

  it('steps out one level at a time on nested empty quote lines without lazy continuation (ISC-1695)', () => {
    const step1 = pressEnter('> Outer\n> > Inner\n> > |')
    expect(step1).toBe('> Outer\n> > Inner\n>\n> |')
    // Typing after stepping out stays at depth 1 (not lazily swallowed into depth 2), so Enter
    // continues with a single `> ` and a second Enter exits completely.
    const typed = step1.replace('|', 'Back in outer|')
    const afterTypedEnter = pressEnter(typed)
    expect(afterTypedEnter).toBe('> Outer\n> > Inner\n>\n> Back in outer\n> |')
    expect(pressEnter(afterTypedEnter)).toBe('> Outer\n> > Inner\n>\n> Back in outer\n\n|')

    // Pressing Enter again immediately after stepping out collapses the helper `>` and exits cleanly.
    expect(pressEnter(step1)).toBe('> Outer\n> > Inner\n\n|')

    expect(pressEnter('> Outer\n>> Inner\n>>|')).toBe('> Outer\n>> Inner\n>\n> |')
    const three1 = pressEnter('> a\n> > b\n> > > c\n> > > |')
    expect(three1).toBe('> a\n> > b\n> > > c\n> >\n> > |')
    const three2 = pressEnter(three1)
    expect(three2).toBe('> a\n> > b\n> > > c\n>\n> |')
    expect(pressEnter(three2)).toBe('> a\n> > b\n> > > c\n\n|')

    // Empty nested quote on line 1 needs no blank separator.
    expect(pressEnter('> > |')).toBe('> |')
  })

  it('keeps non-empty quote continuation, quoted lists, and code blocks unchanged (ISC-1696)', () => {
    expect(pressEnter('> Hello|')).toBe('> Hello\n> |')
    expect(pressEnter('> He|llo')).toBe('> He\n> |llo')
    expect(pressEnter('> - item|')).toBe('> - item\n> - |')

    const code = createState('```\n> \n```').update({
      selection: EditorSelection.cursor(6),
    }).state
    ensureSyntaxTree(code, code.doc.length, 5000)
    expect(continueList({ state: code, dispatch: () => undefined })).toBe(false)
  })

  it('ignores read-only documents and undoes in one step (ISC-1697)', () => {
    const locked = createState('> Line\n> ', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.cursor(9),
    }).state
    ensureSyntaxTree(locked, locked.doc.length, 5000)
    let changed = false
    expect(
      continueList({
        state: locked,
        dispatch: () => {
          changed = true
        },
      }),
    ).toBe(true)
    expect(changed).toBe(false)

    let state = createState('> Line\n> ').update({
      selection: EditorSelection.cursor(9),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    continueList({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    expect(state.doc.toString()).toBe('> Line\n\n')
    undo({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    expect(state.doc.toString()).toBe('> Line\n> ')
  })
})
