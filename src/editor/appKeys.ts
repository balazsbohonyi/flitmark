import { Prec, type Extension } from '@codemirror/state'
import { keymap, type EditorView } from '@codemirror/view'

/**
 * Lets the app's own shortcuts win inside the editor. CodeMirror's keymap reads keys before the
 * page's listener does, so a command bound to a key the editor also uses (`Mod+Shift+K` deletes a
 * line) would never run once the user rebinds a command onto it. The workbench installs the one
 * handler that knows the commands; the editor only asks it first, so it stays plain TypeScript
 * with no dependency on the registry.
 */
export type AppKeyHandler = (event: KeyboardEvent) => boolean

let handler: AppKeyHandler = () => false

/** Sets who answers for the app's shortcuts. The function it returns puts the previous one back. */
export function setAppKeyHandler(next: AppKeyHandler): () => void {
  const before = handler
  handler = next
  return () => {
    if (handler === next) handler = before
  }
}

/** Asks the app first about every key press, ahead of every other binding of the editor. */
export const appKeys: Extension = Prec.highest(
  keymap.of([{ any: (_view, event) => handler(event) }]),
)

/** Per-view handler called on Escape after higher-priority editor states and before search marks. */
export type PaneEscapeHandler = () => boolean

const escapeHandlers = new WeakMap<EditorView, PaneEscapeHandler>()

/** Registers a view's Escape handler (for example, closing the pane's Find/Replace bar). */
export function setPaneEscapeHandler(view: EditorView, onEscape: PaneEscapeHandler): void {
  escapeHandlers.set(view, onEscape)
}

/**
 * Gives the pane that owns the view a chance to handle Escape. Mounted at `Prec.low` before
 * `matchTicks`'s `dismissKey`, so it runs after `appKeys` (`Prec.highest`), `imageSelect`
 * (`Prec.high`), `defaultKeymap`'s `simplifySelection` (`Prec.default`), and `diagramEscape`
 * (`Prec.default`), and before folder-search mark dismissal.
 */
export const paneEscape: Extension = Prec.low(
  keymap.of([
    {
      key: 'Escape',
      run: (view) => escapeHandlers.get(view)?.() ?? false,
    },
  ]),
)
