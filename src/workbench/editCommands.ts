import { selectAll } from '@codemirror/commands'
import { EditorSelection } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { documentOfTab, followerOfTab } from '@/documents/store'
import { isReading } from '@/editor/readingView'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { registerCommand } from './commands'
import { findPane } from './splitTree'
import { workbenchLayout } from './store'

/**
 * The Edit commands: Undo, Redo, Cut, Copy, Paste and Select All, for the menu and the palette
 * (P9.3-T48). Each acts on the editor of the active pane's active tab, which is the one that last
 * had focus: a menu click or a palette row moves focus away from the editor, so the command never
 * asks where focus is.
 *
 * Their keys stay with the editor and the browser (`nativeKey`): Ctrl+Z and Ctrl+Y reach the
 * editor's history keys, Ctrl+X, Ctrl+C and Ctrl+V the browser's cut, copy and paste events, which
 * `editor/paste.ts`, `readingView.ts` and `imageSelect.ts` read. So these commands go through the
 * same events and keys, and do what the keys do.
 */

/** The active tab of the active pane and the view that shows it, or null when none does. */
function activeEditor(): { readonly tab: string; readonly view: EditorView } | null {
  const layout = workbenchLayout.value
  const tab = findPane(layout, layout.activePane)?.activeTab ?? null
  const view = tab === null ? null : (followerOfTab(tab)?.view ?? null)
  return tab === null || view === null ? null : { tab, view }
}

const hasEditor = (): boolean => activeEditor() !== null

/** An editor whose text can change: not read-only, and not in reading view (which is read-only). */
const canEdit = (): boolean => {
  const editor = activeEditor()
  return editor !== null && !editor.view.state.readOnly
}

/**
 * Puts the focus back in the editor, so the browser's cut and copy events reach it and not the
 * palette's box. Reading view only moves the focus: `view.focus()` would replace what is selected
 * on the page with the editor's hidden caret, and Copy must copy what the page shows selected.
 */
function focusEditor(view: EditorView): void {
  if (isReading(view.state)) view.contentDOM.focus({ preventScroll: true })
  else view.focus()
}

/**
 * In reading view the browser's copy takes what is selected on the page. While the palette's box
 * has the focus the page's selection reads as empty, and it comes back only once the palette has
 * closed and given the focus back (measured in the real window), so Copy waits for that, up to a
 * short limit: with nothing selected there is nothing to wait for.
 */
async function whenPageSelectionIsBack(): Promise<void> {
  for (let waited = 0; waited < 400; waited += 20) {
    if ((document.getSelection()?.toString() ?? '') !== '') return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

/**
 * Asks the browser to cut or copy, which fires the same event Ctrl+X or Ctrl+C does, so the editor
 * and the reading view write the clipboard themselves (a copy with nothing selected copies the line).
 */
function clipboardEvent(kind: 'cut' | 'copy'): void {
  const editor = activeEditor()
  if (editor === null) return
  focusEditor(editor.view)
  // The only way to make the browser fire its own cut or copy event from a menu; the clipboard
  // API would bypass the editor's handlers.
  document.execCommand(kind)
}

/**
 * A paste event for `text`, fired at the editor as the browser fires one for Ctrl+V. Its handlers
 * (the pasted-link rule, the line breaks, the history entry) are the ones the key uses.
 */
function pasteText(view: EditorView, text: string): void {
  const data = new DataTransfer()
  data.setData('text/plain', text)
  view.contentDOM.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
  )
}

async function pasteActive(): Promise<void> {
  const before = activeEditor()
  if (before === null || before.view.state.readOnly) return
  // The web view refuses the page this read, so the host reads it; an image or nothing gives null.
  const text = await (await getHost()).readClipboardText()
  if (text === null || text === '') return
  // The editor may have changed while the read was waiting; paste into the one that is active now.
  const now = activeEditor()
  if (now === null || now.view.state.readOnly) return
  focusEditor(now.view)
  pasteText(now.view, text)
}

/** The active tab's follower (even before a view mounts), or null. */
function activeFollower() {
  const layout = workbenchLayout.value
  const tab = findPane(layout, layout.activePane)?.activeTab ?? null
  const follower = tab === null ? undefined : followerOfTab(tab)
  return follower ?? null
}

async function pastePlainActive(): Promise<void> {
  const before = activeFollower()
  if (before === null || before.state.readOnly) return
  const text = await (await getHost()).readClipboardText()
  if (text === null || text === '') return
  const now = activeFollower()
  if (now === null || now.state.readOnly) return
  if (now.view !== null) focusEditor(now.view)
  const normalized = text.replace(/\r\n?/g, '\n')
  const spec = now.state.changeByRange((range) => ({
    changes: { from: range.from, to: range.to, insert: normalized },
    range: EditorSelection.cursor(range.from + normalized.length),
  }))
  now.dispatch({ ...spec, scrollIntoView: true, userEvent: 'input.paste' })
}

export const EDIT_COMMAND_IDS = {
  undo: 'edit.undo',
  redo: 'edit.redo',
  cut: 'edit.cut',
  copy: 'edit.copy',
  paste: 'edit.paste',
  pastePlain: 'edit.pastePlain',
  selectAll: 'edit.selectAll',
} as const

/** Registers the six Edit commands and returns a function that removes them. */
export function registerEditCommands(): () => void {
  const disposers = [
    registerCommand({
      id: EDIT_COMMAND_IDS.undo,
      group: 'Edit',
      title: 'Undo',
      nativeKey: 'Mod+Z',
      nativeKeyNote:
        'Steps the active tab back by one change. Tabs that show the same document share its history.',
      // The document's history, so a linked tab shares it, as with the key.
      enabled: () => {
        const editor = activeEditor()
        return (
          editor !== null &&
          !editor.view.state.readOnly &&
          (documentOfTab(editor.tab)?.canUndo() ?? false)
        )
      },
      run: () => {
        const editor = activeEditor()
        if (editor === null) return
        focusEditor(editor.view)
        followerOfTab(editor.tab)?.undo()
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.redo,
      group: 'Edit',
      title: 'Redo',
      // Ctrl+Y, the key the editor uses on Windows (`editor/sync.ts`).
      nativeKey: 'Mod+Y',
      nativeKeyNote: 'Puts back the change you just undid, in the history that Undo uses.',
      enabled: () => {
        const editor = activeEditor()
        return (
          editor !== null &&
          !editor.view.state.readOnly &&
          (documentOfTab(editor.tab)?.canRedo() ?? false)
        )
      },
      run: () => {
        const editor = activeEditor()
        if (editor === null) return
        focusEditor(editor.view)
        followerOfTab(editor.tab)?.redo()
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.cut,
      group: 'Edit',
      title: 'Cut',
      nativeKey: 'Mod+X',
      nativeKeyNote:
        'Moves the selection to the clipboard and removes it from the file. With nothing selected it takes the whole line.',
      enabled: canEdit,
      run: () => {
        clipboardEvent('cut')
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.copy,
      group: 'Edit',
      title: 'Copy',
      nativeKey: 'Mod+C',
      nativeKeyNote:
        'Copies the selection to the clipboard. With nothing selected it copies the whole line, and in reading view it copies the selected text of the page.',
      enabled: hasEditor,
      run: async () => {
        const editor = activeEditor()
        if (editor !== null && isReading(editor.view.state)) await whenPageSelectionIsBack()
        clipboardEvent('copy')
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.paste,
      group: 'Edit',
      title: 'Paste',
      nativeKey: 'Mod+V',
      nativeKeyNote:
        'Inserts the clipboard text at the caret or over the selection, keeping the line endings of the file. A picture on the clipboard pastes only with the key.',
      enabled: canEdit,
      run: async () => {
        try {
          await pasteActive()
        } catch (error) {
          reportError(`Could not paste: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.pastePlain,
      group: 'Edit',
      title: 'Paste as Plain Text',
      description:
        'Inserts the plain text on the clipboard without HTML-to-Markdown conversion or link wrapping.',
      keybinding: 'Mod+Shift+V',
      enabled: () => {
        const follower = activeFollower()
        return follower !== null && !follower.state.readOnly
      },
      run: async () => {
        try {
          await pastePlainActive()
        } catch (error) {
          reportError(`Could not paste: ${error instanceof Error ? error.message : String(error)}`)
        }
      },
    }),
    registerCommand({
      id: EDIT_COMMAND_IDS.selectAll,
      group: 'Edit',
      title: 'Select All',
      nativeKey: 'Mod+A',
      nativeKeyNote: 'Selects all the text of the active tab.',
      enabled: hasEditor,
      run: () => {
        const editor = activeEditor()
        if (editor === null) return
        focusEditor(editor.view)
        selectAll(editor.view)
      },
    }),
  ]
  return () => {
    for (const dispose of disposers) dispose()
  }
}
