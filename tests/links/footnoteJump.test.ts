// @vitest-environment jsdom
/** A footnote in a tab: the jump and the way back (issue #48, ISC-1670). */
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { goBack, resetHistory } from '@/documents/history'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { createView } from '@/editor/create'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { resetWorkbench } from '@/workbench/store'

const text = `# A\n\nx[^a] y\n\n[^a]: Aa\n`

beforeAll(() => {
  // jsdom has no layout; CodeMirror's measuring asks ranges for their boxes.
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
beforeEach(() => {
  setHost(createMockHost({ files: { 'C:/notes/a.md': text } }))
  resetWorkbench()
  resetDocuments()
  resetHistory()
})
afterEach(() => {
  document.body.replaceChildren()
  setHost(undefined)
})

it('Ctrl+click goes to the definition of the same document, and Back returns', async () => {
  const tab = await openPath('C:/notes/a.md')
  const follower = followerOfTab(tab)
  if (follower === undefined) throw new Error('no follower')
  const parent = document.createElement('div')
  document.body.append(parent)
  const view = createView(parent, follower.state)
  follower.show(view)
  const caret = (): number => view.state.selection.main.head
  view.dispatch({ selection: { anchor: 2 } })
  view.contentDOM
    .querySelector('.cm-md-footnote')
    ?.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
    )
  expect(caret()).toBe(text.indexOf('Aa'))
  expect(await goBack()).toBe(true)
  expect(caret()).toBe(2)
  view.destroy()
})
