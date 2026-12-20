// @vitest-environment jsdom
/** The mouse's back and forward buttons (P9.3-T88, ISC-1496 and ISC-1497). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearCommands, registerCommand } from '@/workbench/commands'
import { COMMAND_IDS } from '@/workbench/defaultCommands'
import { installMouseHistory } from '@/workbench/mouseHistory'

const back = vi.fn()
const forward = vi.fn()
const reachedPage = vi.fn()
let uninstall: () => void

const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick']

/**
 * One press over `element`, as a browser sends it: a `pointerdown` that was cancelled is followed by
 * no `mousedown` and no `mouseup`. Returns the events the page could still act on.
 */
function press(button: number, element: Element): Event[] {
  const events = PRESS.map(
    (type) => new MouseEvent(type, { button, bubbles: true, cancelable: true }),
  )
  const sent = events.filter((event) => {
    if (event.type.startsWith('mouse') && events[0]?.defaultPrevented === true) return false
    element.dispatchEvent(event)
    return true
  })
  return sent.filter((event) => !event.defaultPrevented)
}

beforeEach(() => {
  vi.clearAllMocks()
  registerCommand({
    id: COMMAND_IDS.back,
    group: 'Tabs & Navigation',
    title: 'Go Back',
    description: '',
    run: back,
  })
  registerCommand({
    id: COMMAND_IDS.forward,
    group: 'Tabs & Navigation',
    title: 'Go Forward',
    description: '',
    run: forward,
  })
  document.body.innerHTML =
    '<aside></aside><div role="tablist"></div><div class="cm-content">text</div>'
  for (const child of document.body.children) {
    for (const type of PRESS) child.addEventListener(type, reachedPage)
  }
  uninstall = installMouseHistory(window)
})
afterEach(() => {
  uninstall()
  clearCommands()
  document.body.innerHTML = ''
})

describe('the mouse back and forward buttons', () => {
  it('go back and forward once a press, over the editor, the sidebar and the tabs (ISC-1496)', () => {
    const places = [...document.body.children]
    for (const place of places) {
      press(3, place)
      press(4, place)
    }
    expect(places).toHaveLength(3)
    expect(back).toHaveBeenCalledTimes(3)
    expect(forward).toHaveBeenCalledTimes(3)
  })

  it('keep the whole press from the page, so no caret moves and nothing navigates (ISC-1497)', () => {
    for (const place of document.body.children) {
      expect(press(3, place)).toEqual([])
      expect(press(4, place)).toEqual([])
    }
    expect(reachedPage).not.toHaveBeenCalled()
  })

  it.each([
    '<div data-slot="dialog-overlay"></div>',
    '<div data-slot="alert-dialog-overlay"></div>',
    '<div role="dialog" aria-modal="true"></div>',
    '<div role="menu"></div>',
  ])('do nothing behind %s (ISC-1497)', (open) => {
    document.body.insertAdjacentHTML('beforeend', open)
    expect(press(3, document.body)).toEqual([])
    press(4, document.body)
    expect(back).not.toHaveBeenCalled()
    expect(forward).not.toHaveBeenCalled()
  })

  it('leave every other button alone, and stop when told to', () => {
    const text = document.querySelector('.cm-content') ?? document.body
    expect(press(0, text)).toHaveLength(PRESS.length)
    expect(press(1, text)).toHaveLength(PRESS.length)
    uninstall()
    press(3, text)
    expect(back).not.toHaveBeenCalled()
  })
})
