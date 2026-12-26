// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { createState } from '@/editor/create'
import { shiftSection } from '@/editor/format'
import { endingsOf, lineEndingsFor } from '@/editor/lineEndings'
import { moveStructureDown, moveStructureUp } from '@/editor/structuralMove'
import { CRLF, joinWithEndings, LF, type Endings } from '@/lib/endings'

function runMove(marked: string, direction: 'up' | 'down'): { result: string; handled: boolean } {
  const at = marked.indexOf('|')
  let state = createState(marked.replace('|', '')).update({
    selection: EditorSelection.cursor(at),
  }).state
  ensureSyntaxTree(state, state.doc.length, 5000)
  const handled = (direction === 'up' ? moveStructureUp : moveStructureDown)({
    state,
    dispatch: (tr) => {
      state = tr.state
    },
  })
  const head = state.selection.main.head
  const doc = state.doc.toString()
  return { result: doc.slice(0, head) + '|' + doc.slice(head), handled }
}

describe('structural move up/down on lists (ISC-1717)', () => {
  it('moves a bullet item with its nested children up and down and stops at boundaries', () => {
    const doc = '- First\n  - First child\n- Sec|ond\n  - Second child\n- Third\n'
    const up = runMove(doc, 'up')
    expect(up.handled).toBe(true)
    expect(up.result).toBe('- Sec|ond\n  - Second child\n- First\n  - First child\n- Third\n')

    // At the top of the list, stays put and consumes the key.
    const top = runMove(up.result, 'up')
    expect(top.handled).toBe(true)
    expect(top.result).toBe(up.result)

    // Move back down restores exact text and caret.
    expect(runMove(up.result, 'down').result).toBe(doc)

    // Move past Third, then stay put at bottom.
    const bottom = runMove(doc, 'down')
    expect(bottom.result).toBe('- First\n  - First child\n- Third\n- Sec|ond\n  - Second child\n')
    expect(runMove(bottom.result, 'down').result).toBe(bottom.result)
  })

  it('renumbers ordered lists when moving items and keeps all-1 lists intact', () => {
    const ordered = '1. Alpha\n2. Be|ta\n   - child\n3. Gamma\n'
    const up = runMove(ordered, 'up')
    expect(up.result).toBe('1. Be|ta\n   - child\n2. Alpha\n3. Gamma\n')
    const down = runMove(up.result, 'down')
    expect(down.result).toBe(ordered)

    const allOnes = '1. Alpha\n1. Be|ta\n1. Gamma\n'
    expect(runMove(allOnes, 'up').result).toBe('1. Be|ta\n1. Alpha\n1. Gamma\n')
  })

  it('moves quoted list items within their quoted list', () => {
    const quoted = '> - One\n> - Tw|o\n> - Three\n'
    expect(runMove(quoted, 'up').result).toBe('> - Tw|o\n> - One\n> - Three\n')
  })
})

describe('structural move up/down on heading sections (ISC-1718)', () => {
  it('moves a heading with its subsections past its sibling section and respects parent boundaries', () => {
    const doc = [
      '# Chapter',
      '',
      '## First',
      'Body 1',
      '',
      '### First Sub',
      'Sub body',
      '',
      '## Sec|ond',
      'Body 2',
      '',
      '# Next Chapter',
      '',
    ].join('\n')

    const up = runMove(doc, 'up')
    expect(up.handled).toBe(true)
    expect(up.result).toBe(
      [
        '# Chapter',
        '',
        '## Sec|ond',
        'Body 2',
        '',
        '## First',
        'Body 1',
        '',
        '### First Sub',
        'Sub body',
        '',
        '# Next Chapter',
        '',
      ].join('\n'),
    )

    // Cannot move above parent `# Chapter`.
    expect(runMove(up.result, 'up').result).toBe(up.result)

    // Moving back down restores the original order.
    const back = runMove(up.result, 'down')
    expect(back.result).toBe(doc)

    // Cannot move past `# Next Chapter`.
    expect(runMove(back.result, 'down').result).toBe(doc)
  })

  it('ignores # inside fenced code blocks when finding section bounds', () => {
    const doc = '## A\n```sh\n# comment\n```\n\n## B|\nText\n'
    expect(runMove(doc, 'up').result).toBe('## B|\nText\n\n## A\n```sh\n# comment\n```\n')
  })
})

describe('fallback, mixed line endings and undo (ISC-1719, ISC-1720)', () => {
  it('falls through on plain paragraph lines and multi-line selections (ISC-1719)', () => {
    expect(runMove('Plain |line\nSecond line', 'down').handled).toBe(false)

    const multi = createState('- One\n- Two\n- Three').update({
      selection: EditorSelection.single(0, 10),
    }).state
    ensureSyntaxTree(multi, multi.doc.length, 5000)
    expect(moveStructureDown({ state: multi, dispatch: () => undefined })).toBe(false)
  })

  it('preserves mixed CRLF/LF line endings and undoes in one step (ISC-1720)', () => {
    // Breaks: 0=CRLF (- First), 1=CRLF (  - Child), 2=LF (- Second), 3=CRLF (- Third)
    const text = '- First\n  - Child\n- Second\n- Third\n'
    const endings: Endings = { dominant: CRLF, at: [2], codes: [LF] }
    const raw = joinWithEndings(text, endings)
    expect(raw).toBe('- First\r\n  - Child\r\n- Second\n- Third\r\n')

    let state = createState(text, [lineEndingsFor(endings)]).update({
      selection: EditorSelection.cursor(text.indexOf('Second')),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    moveStructureUp({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    expect(joinWithEndings(state.doc.toString(), endingsOf(state))).toBe(
      '- Second\n- First\r\n  - Child\r\n- Third\r\n',
    )
    undo({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    expect(joinWithEndings(state.doc.toString(), endingsOf(state))).toBe(raw)
  })
})

describe('Raise Section and Lower Section (ISC-1721, ISC-1722)', () => {
  function runShift(marked: string, dir: 'raise' | 'lower'): string {
    const at = marked.indexOf('|')
    const state = createState(marked.replace('|', '')).update({
      selection: EditorSelection.cursor(at),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    const spec = shiftSection(state, dir)
    if (spec === null) return marked
    const next = state.update(spec).state
    const head = next.selection.main.head
    const doc = next.doc.toString()
    return doc.slice(0, head) + '|' + doc.slice(head)
  }

  it('shifts a heading and all descendant headings atomically while skipping code blocks', () => {
    const doc = [
      '## Sec|tion',
      'Body',
      '### Child',
      '```md',
      '#### Not a heading',
      '```',
      '#### Grandchild',
      '## Sibling',
    ].join('\n')

    const raised = runShift(doc, 'raise')
    expect(raised).toBe(
      [
        '# Sec|tion',
        'Body',
        '## Child',
        '```md',
        '#### Not a heading',
        '```',
        '### Grandchild',
        '## Sibling',
      ].join('\n'),
    )
    // Already H1 -> atomic no-op.
    expect(runShift(raised, 'raise')).toBe(raised)

    // Lowering doc leaves ## Sibling alone and raises back cleanly.
    const lowered = runShift(doc, 'lower')
    expect(lowered).toBe(
      [
        '### Sec|tion',
        'Body',
        '#### Child',
        '```md',
        '#### Not a heading',
        '```',
        '##### Grandchild',
        '## Sibling',
      ].join('\n'),
    )
    expect(runShift(lowered, 'raise')).toBe(doc)

    // Atomic refusal when any descendant is H6.
    const deep = '### Top|\n###### Deepest\n'
    expect(runShift(deep, 'lower')).toBe(deep)
  })

  it('ignores non-heading lines and read-only views (ISC-1722)', () => {
    expect(runShift('Plain |text', 'raise')).toBe('Plain |text')

    const locked = createState('## Heading\n### Child\n', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.cursor(4),
    }).state
    expect(shiftSection(locked, 'raise')).toBeNull()
    expect(moveStructureDown({ state: locked, dispatch: () => undefined })).toBe(false)
  })
})
