// @vitest-environment jsdom
/** ISC-54: list markers render styled, and stay in the text. */
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, Text, type StateCommand } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { describe, expect, it } from 'vitest'
import { createFollowerState, createState } from '@/editor/create'
import { continueList, indentListItem, outdentListItem } from '@/editor/lists'
import { bulletsOf, hidden, markedText, scanAll, stateOf } from '../helpers/preview'

describe('lists', () => {
  it('styles bullet and number markers and hides nothing', () => {
    const doc = '- one\n* two\n+ three\n\n1. first\n2) second\n\nend'
    const state = stateOf(doc)
    const items = scanAll(state)
    // A bullet is drawn as a dash (P9.1-T19); the numbers keep their mark.
    expect(bulletsOf(state, items)).toEqual(['-', '*', '+'])
    expect(markedText(state, items)).toEqual(['cm-md-list-mark: 1.', 'cm-md-list-mark: 2)'])
    expect(hidden(items)).toEqual([])
  })

  it('styles nested markers and the marker of a task item', () => {
    const doc = '- a\n  - b\n    1. c\n- [ ] task\n\nend'
    const state = stateOf(doc)
    const items = scanAll(state)
    expect(bulletsOf(state, items)).toEqual(['-', '-', '-'])
    expect(markedText(state, items)).toEqual(['cm-md-list-mark: 1.'])
  })

  it('does not treat a dash inside text as a marker', () => {
    const state = stateOf('a - b and 1. c\n\nend')
    expect(markedText(state, scanAll(state))).toEqual([])
  })

  it('styles emphasis inside an item', () => {
    const state = stateOf('- some **bold** item\n\nend')
    expect(markedText(state, scanAll(state))).toContain('cm-md-strong: **bold**')
  })
})

describe('list editing (ISC-90 to ISC-94)', () => {
  /** Runs a command on `doc`, where `|` is the caret, and returns the text with the caret back in. */
  function run(marked: string, command: StateCommand): string {
    const at = marked.indexOf('|')
    let state = createState(marked.replace('|', '')).update({
      selection: EditorSelection.cursor(at),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    command({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    const head = state.selection.main.head
    const doc = state.doc.toString()
    return doc.slice(0, head) + '|' + doc.slice(head)
  }

  it('Enter continues a bullet, a number and a quoted list (ISC-90)', () => {
    expect(run('- one|', continueList)).toBe('- one\n- |')
    expect(run('* one|', continueList)).toBe('* one\n* |')
    expect(run('1. a|', continueList)).toBe('1. a\n2. |')
    expect(run('> - q|', continueList)).toBe('> - q\n> - |')
    expect(run('- a\n  - b|', continueList)).toBe('- a\n  - b\n  - |')
  })

  it('Enter continues a checkbox list with an unchecked box (ISC-91)', () => {
    expect(run('- [x] done|', continueList)).toBe('- [x] done\n- [ ] |')
    expect(run('- [ ] todo|', continueList)).toBe('- [ ] todo\n- [ ] |')
  })

  it('Enter on an empty item ends the list, with a blank line after it (ISC-92)', () => {
    expect(run('- one\n- |', continueList)).toBe('- one\n\n|')
    expect(run('- one\n- [ ] |', continueList)).toBe('- one\n\n|')
    expect(run('1. a\n2. |', continueList)).toBe('1. a\n\n|')
    expect(run('- |', continueList)).toBe('|')
  })

  it('Enter on an empty nested item steps out one level', () => {
    expect(run('- a\n  - b\n  - |', continueList)).toBe('- a\n  - b\n- |')
  })

  it('Enter outside a list and in the middle of an item behaves as usual', () => {
    // Outside a list the command declines, so CodeMirror's plain Enter runs next.
    const state = createState('plain').update({ selection: EditorSelection.cursor(5) }).state
    expect(continueList({ state, dispatch: () => undefined })).toBe(false)
    expect(run('- on|e', continueList)).toBe('- on\n- |e')
  })

  it('Tab nests an item under the one before, with its children (ISC-93)', () => {
    expect(run('- a\n- b|', indentListItem)).toBe('- a\n  - b|')
    expect(run('1. a\n2. b|', indentListItem)).toBe('1. a\n   2. b|')
    expect(run('- a\n- b|\n  - c', indentListItem)).toBe('- a\n  - b|\n    - c')
  })

  it('Tab on the first item changes nothing but still takes the key', () => {
    expect(run('- a|\n- b', indentListItem)).toBe('- a|\n- b')
    expect(run('plain|', indentListItem)).toBe('plain|')
  })

  it('Shift+Tab moves a nested item out one level, with its children (ISC-94)', () => {
    expect(run('- a\n  - b|', outdentListItem)).toBe('- a\n- b|')
    expect(run('- a\n  - b|\n    - c', outdentListItem)).toBe('- a\n- b|\n  - c')
    expect(run('1. a\n   1. b|', outdentListItem)).toBe('1. a\n1. b|')
    expect(run('- top|', outdentListItem)).toBe('- top|')
    // A top-level item stays put, but the key is still taken so focus does not leave the editor.
    const top = createState('- top').update({ selection: EditorSelection.cursor(5) }).state
    ensureSyntaxTree(top, top.doc.length, 5000)
    expect(outdentListItem({ state: top, dispatch: () => undefined })).toBe(true)
  })

  it('Tab then Shift+Tab gives the same text back', () => {
    for (const doc of ['- a\n- b|', '- a\n- b|\n  - c', '1. a\n2. b|']) {
      expect(run(run(doc, indentListItem), outdentListItem)).toBe(doc)
    }
  })

  it('take the key but change nothing in a read-only document', () => {
    const state = createState('- a\n- b', [EditorState.readOnly.of(true)]).update({
      selection: EditorSelection.cursor(7),
    }).state
    let changed = false
    const dispatch = () => {
      changed = true
    }
    expect(indentListItem({ state, dispatch })).toBe(true)
    expect(outdentListItem({ state, dispatch })).toBe(true)
    expect(changed).toBe(false)
  })

  it("are bound in every follower, above CodeMirror's own Enter", () => {
    const follower = createFollowerState({
      doc: Text.of(['- a', '- ']),
      selection: EditorSelection.single(6),
    })
    ensureSyntaxTree(follower, follower.doc.length, 5000)
    const enter = follower
      .facet(keymap)
      .flat()
      .filter((binding) => binding.key === 'Enter')
    expect(enter[0]?.run).toBe(continueList)
  })
})

describe('list indentation (issue #28)', () => {
  /** Runs `doc` with the caret at `|` through one command. */
  function run(marked: string, command: StateCommand): string {
    const at = marked.indexOf('|')
    let state = createState(marked.replace('|', '')).update({
      selection: EditorSelection.cursor(at),
    }).state
    ensureSyntaxTree(state, state.doc.length, 5000)
    command({
      state,
      dispatch: (tr) => {
        state = tr.state
      },
    })
    const head = state.selection.main.head
    const doc = state.doc.toString()
    return doc.slice(0, head) + '|' + doc.slice(head)
  }

  /** Types `first`, then runs each step: a string is typed, a command is pressed. */
  function typeKeys(first: string, steps: (string | StateCommand)[]): EditorState {
    let state = createState(first).update({ selection: EditorSelection.cursor(first.length) }).state
    for (const step of steps) {
      if (typeof step === 'string') {
        const at = state.selection.main.head
        state = state.update({
          changes: { from: at, insert: step },
          selection: EditorSelection.cursor(at + step.length),
        }).state
      } else {
        ensureSyntaxTree(state, state.doc.length, 5000)
        step({
          state,
          dispatch: (tr) => {
            state = tr.state
          },
        })
      }
    }
    return state
  }

  /** The numbers of the lines that start a list item. */
  function itemLines(state: EditorState): number[] {
    const lines = new Set<number>()
    ensureSyntaxTree(state, state.doc.length, 5000)?.iterate({
      enter: (node) => {
        if (node.name === 'ListItem') lines.add(state.doc.lineAt(node.from).number)
      },
    })
    return [...lines]
  }

  const E = continueList
  const T = indentListItem

  /** The issue's keys: two items, Tab, two, Tab, then seven more with Enter alone. */
  function ownerKeys(word: (n: number) => string): (string | StateCommand)[] {
    const keys: (string | StateCommand)[] = [E, word(2), E, T, word(3), E, word(4), E, T, word(5)]
    for (let n = 6; n <= 11; n++) keys.push(E, word(n))
    return keys
  }

  it('Enter keeps the level of the item, in the key sequence of the issue (ISC-1586)', () => {
    const item = (n: number) => `item ${n}`
    const bullets = typeKeys('- item 1', ownerKeys(item))
    expect(bullets.doc.toString().split('\n')).toEqual([
      '- item 1',
      '- item 2',
      '  - item 3',
      '  - item 4',
      '    - item 5',
      ...[6, 7, 8, 9, 10, 11].map((n) => `    - item ${n}`),
    ])
    expect(itemLines(bullets)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])

    const tasks = typeKeys('- [ ] item 1', ownerKeys(item))
    const taskLeads = tasks.doc
      .toString()
      .split('\n')
      .map((line) => /^[ \t]*/.exec(line)?.[0])
    expect(taskLeads).toEqual(['', '', '  ', '  ', '    ', ...Array<string>(6).fill('    ')])
    expect(itemLines(tasks)).toHaveLength(11)

    const numbers = typeKeys('1. item 1', ownerKeys(item))
    const numberLeads = numbers.doc
      .toString()
      .split('\n')
      .map((line) => /^[ \t]*/.exec(line)?.[0])
    expect(numberLeads).toEqual([
      '',
      '',
      '   ',
      '   ',
      '      ',
      ...Array<string>(6).fill('      '),
    ])
    expect(itemLines(numbers)).toHaveLength(11)
  })

  it('Enter copies the leading whitespace of the item, tabs included (ISC-1586)', () => {
    expect(run('- a\n\t- b|', E)).toBe('- a\n\t- b\n\t- |')
    expect(run('- a\n\t- b\n\t\t- c|', E)).toBe('- a\n\t- b\n\t\t- c\n\t\t- |')
    expect(run('- a\n  - b\n    - c\n\t- d|', E)).toBe('- a\n  - b\n    - c\n\t- d\n\t- |')
    expect(run('- a\n  - b\n    - c\n\t- d\n\t - e|', E)).toBe(
      '- a\n  - b\n    - c\n\t- d\n\t - e\n\t - |',
    )
  })

  it('Anti: Enter and Tab never write a tab into a list indented with spaces (ISC-1587)', () => {
    const state = typeKeys('- a', [E, 'b', E, T, 'c', E, T, 'd', E, T, 'e', E, 'f', E, T, 'g'])
    expect(state.doc.toString()).not.toContain('\t')
    expect(itemLines(state)).toHaveLength(7)
  })

  it('Tab nests with a tab under a tab-indented item, with spaces when one is too short (ISC-1588)', () => {
    expect(run('- a\n\t- b\n\t- c|', T)).toBe('- a\n\t- b\n\t\t- c|')
    expect(run('- a\n\t- b\n\t- c|\n\t  - d', T)).toBe('- a\n\t- b\n\t\t- c|\n\t\t  - d')
    // `100. ` is five columns wide, one more than a tab adds. (A list that starts at 100 cannot
    // interrupt a paragraph, hence the blank line.)
    expect(run('- a\n\n\t100. b\n\t101. c|', T)).toBe('- a\n\n\t100. b\n\t     101. c|')
    for (const doc of ['- a\n\t- b\n\t- c|', '- a\n\t- b\n\t- c|\n\t  - d']) {
      expect(run(run(doc, T), outdentListItem)).toBe(doc)
    }
  })

  it('the list keys count a tab to the next tab stop, so mixed lines move (ISC-1589)', () => {
    // A space in front of a tab moves nothing on screen; the space goes after it.
    expect(run('- a\n  - b\n    - c\n\t- d\n\t - e|', T)).toBe(
      '- a\n  - b\n    - c\n\t- d\n\t  - e|',
    )
    expect(run('- a\n  - b\n\t- |', outdentListItem)).toBe('- a\n  - b\n  - |')
    expect(run('- a\n  - b\n\t- |', E)).toBe('- a\n  - b\n  - |')
    expect(run('- a\n\t- b\n\t\t- c|', outdentListItem)).toBe('- a\n\t- b\n\t- c|')
  })

  it('Tab and Shift+Tab leave the whitespace of code inside an item as it is (ISC-1590)', () => {
    const spaces = '- a\n- b|\n  ```\n  \tcmd\n  ```'
    expect(run(spaces, T)).toBe('- a\n  - b|\n    ```\n    \tcmd\n    ```')
    const tabs = '- a\n\t- b\n\t- c|\n\t  ```\n\t  \tcmd\n\t  ```'
    expect(run(tabs, T)).toBe('- a\n\t- b\n\t\t- c|\n\t\t  ```\n\t\t  \tcmd\n\t\t  ```')
    for (const doc of [spaces, tabs]) {
      expect(run(run(doc, T), outdentListItem)).toBe(doc)
    }
  })

  it('Tab into a list with items lines the item up with the one above it (ISC-1591)', () => {
    expect(run('- a\n\t- b\n- c|', T)).toBe('- a\n\t- b\n\t- c|')
    expect(run('- a\n    - b\n- c|', T)).toBe('- a\n    - b\n    - c|')
    expect(run('- a\n\t- b\n- c|\n  - d', T)).toBe('- a\n\t- b\n\t- c|\n\t  - d')
    for (const doc of ['- a\n\t- b\n- c|', '- a\n\t- b\n- c|\n  - d']) {
      expect(run(run(doc, T), outdentListItem)).toBe(doc)
    }
  })

  it('Enter under an item of a tab-indented list keeps its tab (ISC-1586)', () => {
    expect(run('- a\n\t- b\n\t  text|', E)).toBe('- a\n\t- b\n\t  text\n\t  |')
    // A loose list gets its blank line, and the new item its sibling's tab.
    // (CodeMirror's blank line holds a space, as it did before; only the item is checked.)
    expect(run('- a\n\t- b\n\n\t- c|', E).split('\n').slice(-1)).toEqual(['\t- |'])
  })

  describe('in a quote (issue #29)', () => {
    /** How many list items each item line of `marked` is nested in, itself included. */
    function levels(marked: string): number[] {
      const state = createState(marked.replace('|', ''))
      const found: number[] = []
      let depth = 0
      ensureSyntaxTree(state, state.doc.length, 5000)?.iterate({
        enter: (node) => {
          if (node.name === 'ListItem') found.push(++depth)
        },
        leave: (node) => {
          if (node.name === 'ListItem') depth--
        },
      })
      return found
    }

    /** Tab turns `before` into `after`, and Shift+Tab turns it back. */
    function expectRoundTrip(before: string, after: string): void {
      expect(run(before, T)).toBe(after)
      expect(run(after, outdentListItem)).toBe(before)
    }

    it('Tab nests a quoted item and Shift+Tab moves it back (ISC-1592, ISC-1593)', () => {
      const typed = typeKeys('> - a', [E, 'b', E, T, 'c'])
      expect(typed.doc.toString()).toBe('> - a\n> - b\n>   - c')
      expect(levels('> - a\n> - b\n>   - c')).toEqual([1, 1, 2])
      expectRoundTrip('> - a\n> - b|', '> - a\n>   - b|')
      expectRoundTrip('> 1. a\n> 2. b|', '> 1. a\n>    2. b|')
      expectRoundTrip('> - [ ] a\n> - [ ] b|', '> - [ ] a\n>   - [ ] b|')
      expectRoundTrip('> > - a\n> > - b|', '> > - a\n> >   - b|')
    })

    it('an empty quoted item moves in and straight back out (ISC-1592, ISC-1593)', () => {
      expectRoundTrip('> - a\n> - b\n> - |', '> - a\n> - b\n>   - |')
      expectRoundTrip('> 1. a\n> 2. |', '> 1. a\n>    2. |')
      expectRoundTrip('> - [ ] a\n> - [ ] |', '> - [ ] a\n>   - [ ] |')
    })

    it('moves everything under a quoted item, and only behind the quote bars (ISC-1594)', () => {
      expectRoundTrip(
        '> - a\n> - b|\n>   - c\n>\n>   ```\n>   \tcmd\n>   > x\n>   ```\n> - d',
        '> - a\n>   - b|\n>     - c\n>\n>     ```\n>     \tcmd\n>     > x\n>     ```\n> - d',
      )
      // A line that continues the paragraph without its quote bar stays as it is.
      expectRoundTrip('> - a\n> - b|\nlazy', '> - a\n>   - b|\nlazy')
      expectRoundTrip('> > - a\n> > - b|\n> lazy', '> > - a\n> >   - b|\n> lazy')
    })

    it('moves items of a quote that is itself in a list (ISC-1592, ISC-1593)', () => {
      expectRoundTrip('- > - a\n  > - b|', '- > - a\n  >   - b|')
      expectRoundTrip('- x\n\n  > - a\n  > - b|', '- x\n\n  > - a\n  >   - b|')
      // The outer item's own Tab still moves the quote with it.
      expectRoundTrip('- x\n- y|\n  > - a', '- x\n  - y|\n    > - a')
    })

    it('measures tabs from where the quote bar puts them (ISC-1595)', () => {
      expectRoundTrip('> - a\n> \t- b\n> \t- c|', '> - a\n> \t- b\n> \t\t- c|')
      expectRoundTrip('> - a\n> \t- b\n> - c|', '> - a\n> \t- b\n> \t- c|')
      expect(levels('> - a\n> \t- b\n> \t\t- c')).toEqual([1, 2, 3])
      expectRoundTrip('> - a\n> \t- b\n> - c|\n>   - d', '> - a\n> \t- b\n> \t- c|\n>     - d')
      expect(levels('> - a\n> \t- b\n> \t- c\n>     - d')).toEqual([1, 2, 2, 3])
      // The blank after a bar belongs to the bar, a tab too, so this `b` starts out at the margin.
      expect(levels('> - a\n>\t- b')).toEqual([1, 1])
      expectRoundTrip('> - a\n>\t- b|', '> - a\n>\t  - b|')
      expect(levels('> - a\n>\t  - b')).toEqual([1, 2])
    })

    it('nests behind a quote bar with no space after it (ISC-1592)', () => {
      // The first space after a bar belongs to the bar.
      expect(run('>- a\n>- b|', T)).toBe('>- a\n>   - b|')
      expect(levels('>- a\n>   - b')).toEqual([1, 2])
      expect(levels(run('>- a\n>   - b|', outdentListItem))).toEqual([1, 1])
      expect(run('>- a\n>   - b\n>- c|', T)).toBe('>- a\n>   - b\n>   - c|')
      expect(run('> - a\n> \t- b\n>- c|', T)).toBe('> - a\n> \t- b\n> \t- c|')
    })

    it('does in a quote what it does outside one, for any list of spaces (ISC-1596)', () => {
      let seed = 29
      const pick = (count: number) => {
        seed = (seed * 48271) % 2147483647
        return seed % count
      }
      let moved = 0
      for (let round = 0; round < 50; round++) {
        // A random list: each item at most one level deeper than the one before it.
        const lines: string[] = []
        const indents = ['']
        const items: number[] = []
        for (let n = 0; n < 6; n++) {
          const depth = pick(indents.length)
          const indent = indents[depth] ?? ''
          const marker = ['- ', '1. ', '- [ ] '][pick(3)] ?? '- '
          items.push(lines.length)
          lines.push(`${indent}${marker}item`)
          const inner = indent + ' '.repeat(marker === '1. ' ? 3 : 2)
          indents.splice(depth + 1, indents.length, inner)
          if (pick(4) === 0) lines.push(`${inner}more`)
          if (pick(6) === 0) lines.push(`${inner}\`\`\``, `${inner}  code`, `${inner}\`\`\``)
        }
        const at = items[pick(items.length)] ?? 0
        const plain = lines.map((line, n) => (n === at ? `${line}|` : line)).join('\n')
        const bars = pick(2) === 0 ? '> ' : '> > '
        const quote = (text: string) => text.replace(/^/gm, bars)
        for (const command of [T, outdentListItem]) {
          const after = run(plain, command)
          if (after !== plain) moved++
          expect(run(quote(plain), command)).toBe(quote(after))
        }
      }
      expect(moved).toBeGreaterThan(25)
    })

    it('leaves first items alone and declines outside a list', () => {
      expect(run('> - a|\n> - b', T)).toBe('> - a|\n> - b')
      expect(run('> - a|', outdentListItem)).toBe('> - a|')
      for (const doc of ['> text', '> - a\n>   more', '- a\n\n  ```\n  > - x\n  ```']) {
        const at = doc.startsWith('-') ? doc.indexOf('x') : doc.length
        const state = createState(doc).update({ selection: EditorSelection.cursor(at) }).state
        ensureSyntaxTree(state, state.doc.length, 5000)
        expect(indentListItem({ state, dispatch: () => undefined })).toBe(false)
      }
    })
  })
})

describe('Tab and Shift+Tab in a view', () => {
  /** Presses a key in a follower view of `doc` with the caret at `|`, and returns the result. */
  function press(marked: string, shiftKey = false): { text: string; taken: boolean } {
    const at = marked.indexOf('|')
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createFollowerState({
        doc: Text.of(marked.replace('|', '').split('\n')),
        selection: EditorSelection.single(at),
      }),
      parent,
    })
    ensureSyntaxTree(view.state, view.state.doc.length, 5000)
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      code: 'Tab',
      keyCode: 9,
      shiftKey,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(event)
    const head = view.state.selection.main.head
    const doc = view.state.doc.toString()
    view.destroy()
    return { text: doc.slice(0, head) + '|' + doc.slice(head), taken: event.defaultPrevented }
  }

  it('Tab outside a list inserts a tab at the caret and keeps focus in the editor', () => {
    expect(press('plain| text')).toEqual({ text: 'plain\t| text', taken: true })
  })

  it('Shift+Tab outside a list outdents the line and keeps focus in the editor', () => {
    expect(press('\tindented| line', true)).toEqual({ text: 'indented| line', taken: true })
  })

  it('Tab on a list item still nests it rather than inserting a tab', () => {
    expect(press('- a\n- b|')).toEqual({ text: '- a\n  - b|', taken: true })
  })

  it('Tab and Shift+Tab move a quoted item, and Tab in quoted text inserts a tab', () => {
    expect(press('> - a\n> - b|')).toEqual({ text: '> - a\n>   - b|', taken: true })
    expect(press('> - a\n>   - b|', true)).toEqual({ text: '> - a\n> - b|', taken: true })
    expect(press('> plain|')).toEqual({ text: '> plain\t|', taken: true })
  })
})
