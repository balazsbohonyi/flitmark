// @vitest-environment jsdom
/**
 * The Edit commands (P9.3-T48, ISC-1347 to ISC-1349): Undo, Redo, Cut, Copy, Paste and Select All
 * as registry commands that act on the active editor, with keys the registry shows but never takes.
 * ISC-1350 (the same bytes as Ctrl+V) needs a real clipboard, so it is checked in the real window.
 */
import { EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import {
  clearCommands,
  commandForEvent,
  getCommand,
  hasNativeKey,
  isCommandEnabled,
  keybindingProblems,
  listCommands,
  runCommand,
  setKeybindingOverrides,
  shortcutLabel,
} from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { installKeybindings } from '@/workbench/keyboard'
import PaneView from '@/workbench/PaneView.vue'
import { panesOf } from '@/workbench/splitTree'
import { resetWorkbench, selectTab, workbenchLayout } from '@/workbench/store'
import { toggleReading } from '@/workbench/viewMode'

const EDIT = [
  COMMAND_IDS.undo,
  COMMAND_IDS.redo,
  COMMAND_IDS.cut,
  COMMAND_IDS.copy,
  COMMAND_IDS.paste,
  COMMAND_IDS.selectAll,
] as const

/** What jsdom lacks of the clipboard, as much as the editor's handlers read. */
class FakeData {
  readonly #data = new Map<string, string>()
  files: File[] = []
  setData(type: string, value: string): void {
    this.#data.set(type, value)
  }
  getData(type: string): string {
    return this.#data.get(type) ?? ''
  }
  clearData(): void {
    this.#data.clear()
  }
}
class FakeClipboardEvent extends Event {
  readonly clipboardData: FakeData | null
  constructor(
    type: string,
    init: { clipboardData?: FakeData; bubbles?: boolean; cancelable?: boolean },
  ) {
    super(type, init)
    this.clipboardData = init.clipboardData ?? null
  }
}

let app: App | undefined
let removeCommands: () => void
let removeKeys: (() => void) | undefined
let host: MockHost
/** What the browser's cut and copy put on the clipboard, as the editor's handlers wrote it. */
let copied: string | null
let executed: string[]
/** The element that had focus when the browser was asked to cut or copy. */
let focusedAtExec: Element | null

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function mountPanes(): void {
  const parent = document.createElement('div')
  document.body.append(parent)
  const panes = () =>
    panesOf(workbenchLayout.value).map((pane) =>
      h(PaneView, {
        key: pane.id,
        pane,
        active: pane.id === workbenchLayout.value.activePane,
      }),
    )
  app = createApp({ render: () => h(TooltipProvider, null, { default: panes }) })
  app.mount(parent)
}

async function start(files: Record<string, string>, open: string): Promise<string> {
  host = createMockHost({ files })
  setHost(host)
  const tab = await openPath(open)
  mountPanes()
  await settle()
  return tab
}

const viewOf = (): EditorView => {
  const element = document.querySelector<HTMLElement>('.cm-editor')
  const view = element === null ? null : EditorView.findFromDOM(element)
  if (view === null) throw new Error('no editor on screen')
  return view
}

const text = (tab: string): string => followerOfTab(tab)?.state.doc.toString() ?? ''

/** Types as a user does, so the edit goes to the document's history. */
function type(view: EditorView, from: number, insert: string): void {
  view.dispatch({ changes: { from, insert }, userEvent: 'input.type' })
}

beforeEach(() => {
  if (!('getClientRects' in Range.prototype)) {
    Object.assign(Range.prototype, { getClientRects: () => [] })
  }
  copied = null
  executed = []
  focusedAtExec = null
  Object.assign(globalThis, { DataTransfer: FakeData, ClipboardEvent: FakeClipboardEvent })
  // The browser's own cut and copy: it fires the event at the focused editor, which writes the clipboard.
  Object.assign(document, {
    execCommand: (command: string) => {
      executed.push(command)
      focusedAtExec = document.activeElement
      const data = new FakeData()
      viewOf().contentDOM.dispatchEvent(
        new FakeClipboardEvent(command, { clipboardData: data, bubbles: true, cancelable: true }),
      )
      copied = data.getData('text/plain')
      return true
    },
  })
  resetWorkbench()
  resetDocuments()
  removeCommands = registerDefaultCommands()
})

afterEach(() => {
  removeKeys?.()
  removeKeys = undefined
  app?.unmount()
  app = undefined
  removeCommands()
  clearCommands()
  resetWorkbench()
  resetDocuments()
  setHost(undefined)
  document.body.replaceChildren()
})

describe('ISC-1347: the Edit commands are in the registry', () => {
  it('has six fixed-key commands plus rebindable Paste as Plain Text in the Edit group', () => {
    const edit = listCommands().filter((command) => command.group === 'Edit')
    expect(edit.map((command) => command.id).sort()).toEqual(
      [...EDIT, COMMAND_IDS.pastePlain, COMMAND_IDS.renameHeading].sort(),
    )
    expect(edit.map((command) => command.title).sort()).toEqual(
      [
        'Copy',
        'Cut',
        'Paste',
        'Paste as Plain Text',
        'Redo',
        'Rename Heading...',
        'Select All',
        'Undo',
      ].sort(),
    )
    expect(Object.fromEntries(EDIT.map((id) => [id, shortcutLabel(id, 'other')]))).toEqual({
      'edit.undo': 'Ctrl+Z',
      'edit.redo': 'Ctrl+Y',
      'edit.cut': 'Ctrl+X',
      'edit.copy': 'Ctrl+C',
      'edit.paste': 'Ctrl+V',
      'edit.selectAll': 'Ctrl+A',
    })
    expect(shortcutLabel(COMMAND_IDS.pastePlain, 'other')).toBe('Ctrl+Shift+V')
    expect(EDIT.every((id) => hasNativeKey(id))).toBe(true)
    expect(hasNativeKey(COMMAND_IDS.pastePlain)).toBe(false)
    expect(getCommand(COMMAND_IDS.save) !== undefined && hasNativeKey(COMMAND_IDS.save)).toBe(false)
  })

  it('refuses to give a fixed key to another command, and a new key to an Edit command', () => {
    setKeybindingOverrides({
      [COMMAND_IDS.newFile]: 'Mod+C',
      [COMMAND_IDS.copy]: 'Mod+Shift+J',
      [COMMAND_IDS.save]: 'Mod+Shift+J',
    })
    expect(shortcutLabel(COMMAND_IDS.newFile, 'other')).toBe('Ctrl+N')
    expect(shortcutLabel(COMMAND_IDS.copy, 'other')).toBe('Ctrl+C')
    expect(shortcutLabel(COMMAND_IDS.save, 'other')).toBe('Ctrl+Shift+J')
    const messages = keybindingProblems().map((problem) => problem.message)
    expect(messages.some((message) => message.includes('Mod+C stays with Copy'))).toBe(true)
    expect(messages.some((message) => message.includes('shortcut of Copy is fixed'))).toBe(true)
  })
})

describe('ISC-1348: each command does what its key does', () => {
  it('copies the selection, and a collapsed caret copies its line', async () => {
    const tab = await start({ '/n/a.md': 'hello world\nsecond\n' }, '/n/a.md')
    const view = viewOf()
    view.dispatch({ selection: EditorSelection.range(6, 11) })
    expect(await runCommand(COMMAND_IDS.copy)).toBe(true)
    expect(executed).toEqual(['copy'])
    expect(copied).toBe('world')
    expect(text(tab)).toBe('hello world\nsecond\n')

    view.dispatch({ selection: EditorSelection.cursor(3) })
    await runCommand(COMMAND_IDS.copy)
    expect(copied).toContain('hello world')
  })

  it('cuts the selection out of the document, and undo brings it back', async () => {
    const tab = await start({ '/n/a.md': 'hello world\n' }, '/n/a.md')
    viewOf().dispatch({ selection: EditorSelection.range(5, 11) })
    await runCommand(COMMAND_IDS.cut)
    expect(copied).toBe(' world')
    expect(text(tab)).toBe('hello\n')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(true)
    await runCommand(COMMAND_IDS.undo)
    expect(text(tab)).toBe('hello world\n')
  })

  it('cuts the whole line when nothing is selected (as the Keyboard page says)', async () => {
    const tab = await start({ '/n/a.md': 'hello world\nsecond\n' }, '/n/a.md')
    viewOf().dispatch({ selection: EditorSelection.cursor(3) })
    await runCommand(COMMAND_IDS.cut)
    expect(copied).toContain('hello world')
    expect(text(tab)).toBe('second\n')
  })

  it('pastes the host clipboard through the editor, replacing the selection', async () => {
    const tab = await start({ '/n/a.md': 'hello world\n' }, '/n/a.md')
    viewOf().dispatch({ selection: EditorSelection.range(6, 11) })
    host.clipboardText = 'there\r\nagain'
    await runCommand(COMMAND_IDS.paste)
    // The editor holds line feeds only; the document keeps the endings it had.
    expect(text(tab)).toBe('hello there\nagain\n')
    await runCommand(COMMAND_IDS.undo)
    expect(text(tab)).toBe('hello world\n')
  })

  it('pastes an address over selected text as a link, the rule Ctrl+V uses', async () => {
    const tab = await start({ '/n/a.md': 'see docs here\n' }, '/n/a.md')
    viewOf().dispatch({ selection: EditorSelection.range(4, 8) })
    host.clipboardText = 'https://example.com/docs'
    await runCommand(COMMAND_IDS.paste)
    expect(text(tab)).toBe('see [docs](https://example.com/docs) here\n')
  })

  it('pastes nothing when the clipboard holds no text', async () => {
    const tab = await start({ '/n/a.md': 'keep\n' }, '/n/a.md')
    host.clipboardText = null
    await runCommand(COMMAND_IDS.paste)
    host.clipboardText = ''
    await runCommand(COMMAND_IDS.paste)
    expect(text(tab)).toBe('keep\n')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(false)
  })

  it('selects all', async () => {
    await start({ '/n/a.md': 'hello world\nsecond\n' }, '/n/a.md')
    await runCommand(COMMAND_IDS.selectAll)
    const range = viewOf().state.selection.main
    expect([range.from, range.to]).toEqual([0, viewOf().state.doc.length])
  })

  it('undoes and redoes through the document, and is off when there is nothing to step', async () => {
    const tab = await start({ '/n/a.md': 'abc\n' }, '/n/a.md')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.redo)).toBe(false)
    type(viewOf(), 3, 'd')
    expect(text(tab)).toBe('abcd\n')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(true)
    expect(isCommandEnabled(COMMAND_IDS.redo)).toBe(false)
    await runCommand(COMMAND_IDS.undo)
    expect(text(tab)).toBe('abc\n')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.redo)).toBe(true)
    await runCommand(COMMAND_IDS.redo)
    expect(text(tab)).toBe('abcd\n')
  })

  it('shares one history with a linked tab, as the keys do', async () => {
    const tab = await start({ '/n/a.md': 'abc\n' }, '/n/a.md')
    type(viewOf(), 3, 'd')
    const undone = followerOfTab(tab)?.undo()
    expect(undone).toBe(true)
    expect(text(tab)).toBe('abc\n')
  })

  it('is off with no tab, and does nothing when run', async () => {
    host = createMockHost({ files: {} })
    setHost(host)
    mountPanes()
    await settle()
    for (const id of EDIT) {
      expect(isCommandEnabled(id)).toBe(false)
      expect(await runCommand(id)).toBe(false)
    }
    expect(executed).toEqual([])
  })

  it('leaves Cut, Paste, Undo and Redo off in reading view, and Copy and Select All on', async () => {
    const tab = await start({ '/n/a.md': '# A\n\ntext\n' }, '/n/a.md')
    type(viewOf(), 0, 'x')
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(true)
    toggleReading(tab)
    await settle()
    expect(isCommandEnabled(COMMAND_IDS.cut)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.paste)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.undo)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.redo)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.copy)).toBe(true)
    expect(isCommandEnabled(COMMAND_IDS.selectAll)).toBe(true)
  })

  it('leaves Cut, Paste, Undo and Redo off in a read-only file', async () => {
    host = createMockHost({ files: { '/n/a.md': 'locked\n' } })
    host.files.markUnsupported('/n/a.md')
    setHost(host)
    await openPath('/n/a.md')
    mountPanes()
    await settle()
    expect(isCommandEnabled(COMMAND_IDS.cut)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.paste)).toBe(false)
    expect(isCommandEnabled(COMMAND_IDS.copy)).toBe(true)
  })

  it("puts the focus in the editor before it asks the browser, so the event is not the box's", async () => {
    await start({ '/n/a.md': 'hello world\n' }, '/n/a.md')
    const box = document.createElement('input')
    document.body.append(box)
    box.focus()
    await runCommand(COMMAND_IDS.copy)
    expect(focusedAtExec).toBe(viewOf().contentDOM)
  })

  it('does the same in reading view, where the page keeps its own selection', async () => {
    const tab = await start({ '/n/a.md': '# A\n\ntext\n' }, '/n/a.md')
    toggleReading(tab)
    await settle()
    const box = document.createElement('input')
    document.body.append(box)
    box.focus()
    const replaced = vi.spyOn(viewOf(), 'focus')
    await runCommand(COMMAND_IDS.copy)
    expect(focusedAtExec).toBe(viewOf().contentDOM)
    // `view.focus()` would put the editor's own caret over what is selected on the page.
    expect(replaced).not.toHaveBeenCalled()
  })

  it('acts on the active pane after the focus moved away from the editor', async () => {
    const tab = await start({ '/n/a.md': 'hello world\n' }, '/n/a.md')
    selectTab(tab)
    viewOf().dispatch({ selection: EditorSelection.range(0, 5) })
    const button = document.createElement('button')
    document.body.append(button)
    button.focus()
    await runCommand(COMMAND_IDS.copy)
    expect(copied).toBe('hello')
  })
})

describe('ISC-1349: the six keys stay with the editor and the browser', () => {
  it("still pastes a picture on Ctrl+V, through the editor's own handling and once", async () => {
    const tab = await start({ '/n/a.md': 'hello\n' }, '/n/a.md')
    removeKeys = installKeybindings(window, 'other')
    const view = viewOf()
    view.focus()
    const keydown = new KeyboardEvent('keydown', {
      key: 'v',
      code: 'KeyV',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(keydown)
    // The key is left to the browser, which then fires the paste event the editor reads.
    expect(keydown.defaultPrevented).toBe(false)
    const data = new FakeData()
    data.files = [
      new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'shot.png', {
        type: 'image/png',
      }),
    ]
    view.contentDOM.dispatchEvent(
      new FakeClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
    await settle()
    expect(host.pastedImages).toHaveLength(1)
    expect(text(tab)).toContain('![](')
  })

  const KEYS: readonly { key: string; code: string; id: string }[] = [
    { key: 'z', code: 'KeyZ', id: COMMAND_IDS.undo },
    { key: 'y', code: 'KeyY', id: COMMAND_IDS.redo },
    { key: 'x', code: 'KeyX', id: COMMAND_IDS.cut },
    { key: 'c', code: 'KeyC', id: COMMAND_IDS.copy },
    { key: 'v', code: 'KeyV', id: COMMAND_IDS.paste },
    { key: 'a', code: 'KeyA', id: COMMAND_IDS.selectAll },
  ]

  it('binds none of them, so no key press runs a command', () => {
    for (const { key, code } of KEYS) {
      const event = new KeyboardEvent('keydown', { key, code, ctrlKey: true, cancelable: true })
      expect(commandForEvent(event, 'other')).toBeUndefined()
    }
  })

  it('leaves each press in a text box to the page, and in the editor to its own keys, running nothing', async () => {
    const tab = await start({ '/n/a.md': 'hello\n' }, '/n/a.md')
    const spies = EDIT.map((id) => {
      const command = getCommand(id) as { run: () => void }
      return vi.spyOn(command, 'run')
    })
    removeKeys = installKeybindings(window, 'other')
    const box = document.createElement('input')
    document.body.append(box)
    const press = (target: Element, key: string, code: string): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', {
        key,
        code,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      target.dispatchEvent(event)
      return event
    }
    for (const { key, code } of KEYS) {
      // In a text box nothing takes the press, so the browser's own copy, cut and paste happen there.
      expect(press(box, key, code).defaultPrevented, `${key} in the box`).toBe(false)
    }
    for (const { key, code } of KEYS) press(viewOf().contentDOM, key, code)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    expect(text(tab)).toBe('hello\n')
  })
})
