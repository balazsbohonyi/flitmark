import { runCommand } from './commands'
import { COMMAND_IDS } from './defaultCommands'

/** The commands of the mouse's back and forward buttons, by the number the page gives them. */
const COMMANDS: ReadonlyMap<number, string> = new Map([
  [3, COMMAND_IDS.back],
  [4, COMMAND_IDS.forward],
])

/** Everything one press of a button sends, from the first to the last. */
const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick'] as const

/** What holds the app back while it is open: a dialog, a picker or a menu. */
const BLOCKING =
  '[data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [aria-modal="true"], [role="menu"]'

/**
 * The mouse's back and forward buttons go back and forward, wherever the pointer is. The whole press
 * is taken from the page: the editor would put its caret under the pointer, and the webview has a
 * meaning of its own for these buttons. Returns a function that stops listening.
 */
export function installMouseHistory(target: EventTarget): () => void {
  const onPress = (event: Event): void => {
    if (!(event instanceof MouseEvent)) return
    const id = COMMANDS.get(event.button)
    if (id === undefined) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // Not on `mousedown`: cancelling the `pointerdown` before it means it never comes.
    if (event.type !== 'pointerdown' || document.querySelector(BLOCKING) !== null) return
    runCommand(id).catch((error: unknown) => {
      console.error(`Command "${id}" failed`, error)
    })
  }
  for (const type of PRESS) target.addEventListener(type, onPress, { capture: true })
  return () => {
    for (const type of PRESS) target.removeEventListener(type, onPress, { capture: true })
  }
}
