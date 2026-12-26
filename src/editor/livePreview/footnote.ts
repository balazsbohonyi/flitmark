/**
 * The number of a footnote (issue #48) as on GitHub: a raised `[1]` in place of `[^label]` in text, and
 * `1.` in place of `[^label]:` where it is defined. What the footnotes are is in `footnotes.ts`.
 */
import { WidgetType, type EditorView } from '@codemirror/view'
import { footnoteText } from '../footnotes'
import { followPress, isFollowGesture } from '../links'

/** What stands for the label on the page: of a `use` in text, or of the definition. */
export const footnoteMark = (number: number, use: boolean): string =>
  use ? `[${String(number)}]` : `${String(number)}.`

/**
 * The number as an element. For a `use` its hint is what the footnote says, read as the pointer comes
 * in: the definition can be edited without the number being drawn again.
 */
export function footnoteNumberElement(
  view: EditorView,
  number: number,
  label: string,
  use: boolean,
): HTMLElement {
  const element = document.createElement('span')
  element.className = use ? 'cm-md-footnote cm-md-footnote-use' : 'cm-md-footnote'
  element.textContent = footnoteMark(number, use)
  if (use)
    element.addEventListener('pointerover', () => {
      element.dataset.hint = footnoteText(view.state, label)
    })
  return element
}

export class FootnoteWidget extends WidgetType {
  readonly number: number
  readonly label: string
  /** True for `[^label]` in text, false for the start of a definition. */
  readonly use: boolean

  constructor(number: number, label: string, use: boolean) {
    super()
    this.number = number
    this.label = label
    this.use = use
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof FootnoteWidget &&
      other.number === this.number &&
      other.label === this.label &&
      other.use === this.use
    )
  }

  override toDOM(view: EditorView): HTMLElement {
    const element = footnoteNumberElement(view, this.number, this.label, this.use)
    // Numbers can stand side by side, and a place in the text between two is no answer to which one
    // was pressed, so each follows its own. The editor must not follow a second one after it.
    const follow = (event: MouseEvent): void => {
      if (followPress(view, event, view.posAtDOM(element))) event.stopPropagation()
    }
    element.addEventListener('mousedown', (event) => {
      if (isFollowGesture(event)) follow(event)
    })
    element.addEventListener('click', (event) => {
      if (!isFollowGesture(event)) follow(event)
    })
    return element
  }

  // Any other press is one on the text: it puts the caret by the label, which shows it.
  override ignoreEvent(): boolean {
    return false
  }
}
