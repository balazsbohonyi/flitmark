// @vitest-environment jsdom
/** Back and Forward over every kind of move (P9.3-T86 and T87, F28). Links are in history.test.ts. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EditorView } from '@codemirror/view'
import { nextTick } from 'vue'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { canGoBack, goBack, goForward, historySnapshot, resetHistory } from '@/documents/history'
import { followLinkFrom } from '@/documents/links'
import { flushSession, resetSession, restoreSession, startJournal } from '@/documents/session'
import { documentOfTab, followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { newUntitledTab } from '@/documents/untitled'
import { EMPTY_FIND, findEffect, findNext } from '@/editor/find'
import { openHeading, outlineState, resetOutline } from '@/features/outline/store'
import { startLineJump } from '@/features/palette/lineJump'
import { paletteMode } from '@/features/palette/state'
import { openReference } from '@/features/references/store'
import { openHit } from '@/features/search/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { buildMenuBar, findMenuItem } from '@/shell/menuModel'
import { clearCommands } from '@/workbench/commands'
import { registerDefaultCommands } from '@/workbench/defaultCommands'
import { installKeybindings } from '@/workbench/keyboard'
import { findPane, panesOf } from '@/workbench/splitTree'
import {
  closeTabById,
  focusPane,
  openSettingsTab,
  openTabFor,
  resetWorkbench,
  selectTab,
  splitActivePane,
  workbenchLayout,
} from '@/workbench/store'

const A = 'C:/notes/a.md'
const B = 'C:/notes/b.md'
const C = 'C:/notes/c.md'
/** 200 lines of 8 characters: line `n` starts at `at(n)`. */
const LINES = Array.from({ length: 200 }, (_, i) => `line${String(i + 1).padStart(3, '0')}`)
const at = (line: number): number => (line - 1) * 8
const FILES = {
  [A]: `${LINES.join('\n')}\n`,
  [B]: `${LINES.join('\n')}\n`,
  [C]: '[to b](b.md#far)\n',
}

let host: MockHost
let clock = 0
const stops: (() => void)[] = []

/** Long enough for the next move to be a journey of its own. */
const rest = (): void => {
  clock += 1000
}

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => {
  clock = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  host = createMockHost({ files: FILES })
  setHost(host)
  resetWorkbench()
  resetDocuments()
  resetOutline()
  resetHistory()
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  paletteMode.value = null
  setHost(undefined)
  vi.restoreAllMocks()
})

function active(): string {
  const layout = workbenchLayout.value
  const tab = findPane(layout, layout.activePane)?.activeTab
  if (tab === null || tab === undefined) throw new Error('no active tab')
  return tab
}
function followerOf(tab: string) {
  const follower = followerOfTab(tab)
  if (follower === undefined) throw new Error('no follower')
  return follower
}
const caret = (): number => followerOf(active()).state.selection.main.head
const caretLine = (): number => followerOf(active()).state.doc.lineAt(caret()).number
function click(line: number): void {
  rest()
  followerOf(active()).dispatch({ selection: { anchor: at(line) }, userEvent: 'select.pointer' })
}
const count = (): number => historySnapshot().entries.length

/** The active tab in a real view, as a pane shows it. */
function shown(): EditorView {
  const follower = followerOf(active())
  const parent = document.body.appendChild(document.createElement('div'))
  const view = new EditorView({ state: follower.state, parent })
  follower.show(view)
  stops.push(() => {
    follower.park()
    view.destroy()
    parent.remove()
  })
  return view
}

describe('switching tabs (ISC-1484)', () => {
  it('goes back to the tab that was left, with its caret, after the owner’s own steps', async () => {
    const a = await openPath(A)
    click(50)
    rest()
    const b = await openPath(B)
    click(80)
    rest()
    selectTab(a)
    expect(await goBack()).toBe(true)
    expect(active()).toBe(b)
    expect(caretLine()).toBe(80)
    expect(await goForward()).toBe(true)
    expect(active()).toBe(a)
    expect(caretLine()).toBe(50)
  })

  it('counts another pane taking the focus', async () => {
    const a = await openPath(A)
    click(30)
    splitActivePane('row')
    const right = active()
    expect(right).not.toBe(a)
    await goBack()
    expect(active()).toBe(a)
    expect(caretLine()).toBe(30)
    rest()
    focusPane(panesOf(workbenchLayout.value)[1]?.id ?? '')
    expect(active()).toBe(right)
    await goBack()
    expect(active()).toBe(a)
  })

  it('counts Ctrl+Tab once it is released', async () => {
    const removeCommands = registerDefaultCommands()
    const uninstall = installKeybindings(window, 'other')
    stops.push(uninstall, removeCommands, clearCommands)
    await openPath(A)
    rest()
    const b = await openPath(B)
    rest()
    const before = count()
    const key = { key: 'Tab', code: 'Tab', ctrlKey: true, cancelable: true }
    window.dispatchEvent(new KeyboardEvent('keydown', key))
    expect(count()).toBe(before)
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', code: 'ControlLeft' }))
    await nextTick()
    expect(active()).not.toBe(b)
    await goBack()
    expect(active()).toBe(b)
  })

  it('counts a tab with no caret, so Back from Settings is the note just left (ISC-1490)', async () => {
    await openPath(A)
    rest()
    const b = await openPath(B)
    rest()
    const settings = openSettingsTab()
    rest()
    openTabFor({ kind: 'image', path: 'C:/notes/p.png', size: 1 })
    await goBack()
    expect(active()).toBe(settings)
    await goBack()
    expect(active()).toBe(b)
    await goForward()
    expect(active()).toBe(settings)
  })
})

describe('moving the caret (ISC-1485, ISC-1487, ISC-1488)', () => {
  it('keeps the place left by a move of 10 lines, not of 9', async () => {
    await openPath(A)
    click(50)
    expect(count()).toBe(2)
    click(59)
    expect(count()).toBe(2)
    click(69)
    expect(count()).toBe(3)
    await goBack()
    // The short move updated the place it was made from.
    expect(caretLine()).toBe(59)
  })

  it('adds nothing for typing, a long paste, undo and redo', async () => {
    const tab = await openPath(A)
    click(50)
    const before = count()
    const follower = followerOf(tab)
    const type = (insert: string): void => {
      rest()
      const { head } = follower.state.selection.main
      follower.dispatch({
        changes: { from: head, insert },
        selection: { anchor: head + insert.length },
        userEvent: 'input.type',
      })
    }
    type('x')
    type('pasted\n'.repeat(20))
    rest()
    documentOfTab(tab)?.undo(follower)
    rest()
    documentOfTab(tab)?.redo(follower)
    expect(count()).toBe(before)
    expect(caretLine()).toBe(70)
  })

  it('counts a held arrow key as one move, left from where it began', async () => {
    await openPath(A)
    click(20)
    const before = count()
    rest()
    for (let line = 21; line <= 120; line++) {
      clock += 30
      followerOf(active()).dispatch({ selection: { anchor: at(line) }, userEvent: 'select' })
    }
    expect(count()).toBe(before + 1)
    await goBack()
    expect(caretLine()).toBe(20)
    await goForward()
    expect(caretLine()).toBe(120)
  })

  it('counts going away and back within a journey as no move', async () => {
    await openPath(A)
    click(20)
    const before = count()
    click(90)
    clock += 100
    followerOf(active()).dispatch({ selection: { anchor: at(21) } })
    expect(count()).toBe(before)
  })
})

describe('jumps, all seen by the one observer (ISC-1486)', () => {
  const back = async (tab: string, line: number): Promise<void> => {
    expect(await goBack()).toBe(true)
    expect(active()).toBe(tab)
    expect(caretLine()).toBe(line)
  }

  it('a link, the outline, a search hit and a reference, however near', async () => {
    const c = await openPath(C)
    await followLinkFrom(c, 'b.md')
    await back(c, 1)

    const a = await openPath(A)
    click(20)
    rest()
    outlineState.value = {
      ...outlineState.value,
      headings: [{ level: 1, line: 23, text: 'near' }],
    }
    await openHeading(0)
    expect(caretLine()).toBe(23)
    await back(a, 20)

    rest()
    await openHit({ path: A, line: 24, column: 0, text: 'line024', start: 0, length: 7 })
    expect(caretLine()).toBe(24)
    await back(a, 20)

    rest()
    await openReference({ path: B, line: 100, column: 0, text: '' })
    expect(caretLine()).toBe(100)
    await back(a, 20)
  })

  it('Go to Line, as one place when accepted and none when called off', async () => {
    const a = await openPath(A)
    click(20)
    const before = count()
    const box = async (typed: string[], accept: boolean): Promise<void> => {
      rest()
      paletteMode.value = 'line'
      await nextTick()
      const jump = startLineJump()
      for (const text of typed) {
        rest() // slower than a journey, so only the open box holds it back
        jump?.show(text)
      }
      paletteMode.value = null
      if (!accept) jump?.cancel()
      await nextTick()
    }
    await box(['1', '15', '150'], false)
    expect(caretLine()).toBe(20)
    expect(count()).toBe(before)
    await box(['1', '15', '150'], true)
    expect(count()).toBe(before + 1)
    await back(a, 20)
  })

  it('a Find match and a sticky heading, which move the view itself', async () => {
    const a = await openPath(A)
    const view = shown()
    click(20)
    rest()
    view.dispatch({ effects: findEffect({ ...EMPTY_FIND, search: 'line140' }) })
    findNext(view)
    expect(caretLine()).toBe(140)
    await back(a, 20)
    rest()
    view.dispatch({ selection: { anchor: at(90) }, effects: EditorView.scrollIntoView(at(90)) })
    await back(a, 20)
  })

  it('no module outside history.ts records a place', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    const users = files
      .filter((file) => /\.(ts|vue)$/.test(file))
      .flatMap((file) => {
        const named = /import \{([^}]*)\} from '(?:@\/documents|\.)\/history'/.exec(
          readFileSync(join('src', file), 'utf8'),
        )
        return (named?.[1] ?? '').split(',').map((name) => name.trim())
      })
      .filter((name) => name !== '')
    expect(new Set(users)).toEqual(
      new Set(['canGoBack', 'canGoForward', 'goBack', 'goForward', 'resetHistory']),
    )
  })
})

describe('what is no move (ISC-1489)', () => {
  it('going back and forward', async () => {
    await openPath(A)
    click(50)
    rest()
    await openPath(B)
    const before = count()
    for (let i = 0; i < 5; i++) {
      rest()
      await goBack()
      rest()
      await goForward()
    }
    expect(count()).toBe(before)
  })

  it('restoring the session: only the tab it ends on is a place', async () => {
    await startJournal()
    await openPath(A)
    click(50)
    rest()
    await openPath(B)
    rest()
    await openPath(C)
    await flushSession()
    const next = createMockHost({ files: FILES })
    next.session = host.session
    resetSession()
    resetDocuments()
    resetWorkbench()
    setHost(next)
    await restoreSession()
    stops.push(resetSession)
    expect(historySnapshot().entries.map((entry) => entry.path)).toEqual([C])
  })
})

it('enables Go > Back and Go > Forward exactly when there is a place to go to (ISC-1494)', async () => {
  stops.push(registerDefaultCommands(), clearCommands)
  const state = (): [boolean, boolean] => {
    const on = (id: string): boolean => findMenuItem(buildMenuBar('other'), id)?.disabled !== true
    return [on('navigate.back'), on('navigate.forward')]
  }
  const a = await openPath(A)
  expect(state()).toEqual([false, false])
  rest()
  await openPath(B)
  expect(state()).toEqual([true, false])
  await goBack()
  expect(active()).toBe(a)
  expect(state()).toEqual([false, true])
  click(50)
  expect(state()).toEqual([true, false])
})

describe('landing in the right place (P9.3-T87)', () => {
  it('follows the edits made before a place, in whichever tab they are made (ISC-1491)', async () => {
    const a = await openPath(A)
    click(50)
    rest()
    await openPath(B)
    rest()
    followerOf(a).dispatch({ changes: { from: 0, insert: 'new\n'.repeat(5) } })
    documentOfTab(a)?.undo(followerOf(a))
    documentOfTab(a)?.redo(followerOf(a))
    await goBack()
    expect(active()).toBe(a)
    expect(caretLine()).toBe(55)
    expect(followerOf(a).state.doc.lineAt(caret()).text).toBe('line050')

    // The same for an older place in a document the caret has moved on in.
    click(150)
    rest()
    followerOf(a).dispatch({ changes: { from: 0, insert: 'more\n' } })
    await goBack()
    expect(followerOf(a).state.doc.lineAt(caret()).text).toBe('line050')
  })

  it('passes over everything that is gone in one press (ISC-1492)', async () => {
    const a = await openPath(A)
    click(50)
    rest()
    await newUntitledTab()
    const untitled = active()
    rest()
    const settings = openSettingsTab()
    rest()
    const c = await openPath(C)
    rest()
    const b = await openPath(B)
    rest()
    closeTabById(untitled)
    closeTabById(settings)
    closeTabById(c)
    host.files.delete(C)
    expect(active()).toBe(b)
    expect(await goBack()).toBe(true)
    expect(active()).toBe(a)
    expect(caretLine()).toBe(50)
    expect(canGoBack()).toBe(true) // the top of the file, before the click
    expect(await goForward()).toBe(true)
    expect(active()).toBe(b)
  })

  it('is off when only closed tabs lie behind, and never stops at the place it is at', async () => {
    const a = await openPath(A)
    rest()
    const settings = openSettingsTab()
    rest()
    closeTabById(settings)
    expect(active()).toBe(a)
    expect(canGoBack()).toBe(false)
    expect(await goBack()).toBe(false)
  })

  it('opens another tab of the document when the one it was in has closed', async () => {
    const a = await openPath(A)
    click(50)
    splitActivePane('row')
    const right = active()
    rest()
    await openPath(B)
    rest()
    closeTabById(a)
    await goBack()
    expect(active()).toBe(right)
  })

  it('does not scroll to a place that is on screen, and centers one that is not (ISC-1493)', async () => {
    const a = await openPath(A)
    const follower = followerOf(a)
    const view = shown()
    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 400))
    let top = 100
    vi.spyOn(view, 'coordsAtPos').mockImplementation(() => new DOMRect(0, top, 1, 20))
    const scrolls: string[] = []
    const dispatch = view.dispatch.bind(view)
    vi.spyOn(view, 'dispatch').mockImplementation((...specs: unknown[]) => {
      for (const { effects } of specs as { effects?: unknown }[]) {
        for (const effect of [effects].flat()) {
          const value = (effect as { value?: { y?: string } } | undefined)?.value
          if (value?.y !== undefined) scrolls.push(value.y)
        }
      }
      dispatch(...(specs as Parameters<typeof dispatch>))
    })
    follower.returnTo(at(5))
    expect(caretLine()).toBe(5)
    expect(scrolls).toEqual([])
    top = 900
    follower.returnTo(at(100))
    expect(caretLine()).toBe(100)
    expect(scrolls).toEqual(['center'])
  })
})
