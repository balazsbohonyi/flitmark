// @vitest-environment jsdom
import { undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createState } from '@/editor/create'
import {
  pasteRebaseContext,
  rebaseMarkdownLinks,
  recordInternalCopy,
  resetInternalCopy,
} from '@/editor/rebasePaste'

function dispatchPaste(view: EditorView, text: string): boolean {
  const data = {
    types: ['text/plain'],
    files: [] as unknown as FileList,
    getData: (type: string) => (type === 'text/plain' ? text : ''),
  } as unknown as DataTransfer
  const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', { value: data })
  view.contentDOM.dispatchEvent(event)
  return event.defaultPrevented
}

describe('ISC-1774..1777: cross-folder paste relative link rebasing', () => {
  afterEach(() => {
    resetInternalCopy()
    document.body.replaceChildren()
  })

  it('rebases inline links, images, ref definitions, and HTML tags across folders while preserving suffixes, titles, styles, and CRLF', () => {
    const input = [
      'See [Guide](guide.md#setup "Setup Guide") and [Code](src/app.ts:42) and [Line](api.md#L12).',
      'Image ![Logo](<assets/my logo.png>) and ![Esc](assets/a%20b.png).',
      'HTML <img src="assets/pic.png"> and <a href=\'notes/ref.md#top\'>Ref</a>.',
      '',
      '[def]: ../shared/spec.md#overview "Spec"',
    ].join('\r\n')

    const result = rebaseMarkdownLinks(
      input,
      'C:\\repo\\docs\\a\\source.md',
      'C:\\repo\\docs\\b\\sub\\dest.md',
    )

    expect(result.count).toBe(8)
    expect(result.text).toBe(
      [
        'See [Guide](../../a/guide.md#setup "Setup Guide") and [Code](../../a/src/app.ts:42) and [Line](../../a/api.md#L12).',
        'Image ![Logo](<../../a/assets/my logo.png>) and ![Esc](../../a/assets/a%20b.png).',
        'HTML <img src="../../a/assets/pic.png"> and <a href=\'../../a/notes/ref.md#top\'>Ref</a>.',
        '',
        '[def]: ../../shared/spec.md#overview "Spec"',
      ].join('\r\n'),
    )
  })

  it('leaves web URLs, same-file #anchors, code blocks, inline code, and same-folder pastes untouched', () => {
    const input = [
      'Web [site](https://example.com/a) and [mail](mailto:a@b.com).',
      'Same-file [top](#intro) stays untouched.',
      'Inline code `[skip](other.md)` stays untouched.',
      '```md',
      '[fenced](other.md) ![img](pic.png)',
      '```',
      '',
      '    [indented](other.md)',
    ].join('\n')

    expect(rebaseMarkdownLinks(input, '/docs/a/one.md', '/docs/b/two.md')).toEqual({
      text: input,
      count: 0,
    })

    // Same folder is always a no-op even for relative links.
    const rel = 'See [sibling](other.md) and ![pic](img.png).'
    expect(rebaseMarkdownLinks(rel, '/docs/a/one.md', '/docs/a/two.md')).toEqual({
      text: rel,
      count: 0,
    })
  })

  it('rebases on paste in EditorView in one undoable step, notifies only on rebase, and skips code blocks and read-only views', () => {
    const onRebased = vi.fn()
    const parent = document.createElement('div')
    document.body.append(parent)
    const view = new EditorView({
      state: createState('', [
        pasteRebaseContext.of({ path: () => 'C:/ws/docs/b/target.md', onRebased }),
      ]),
      parent,
    })
    try {
      const copied = 'Read [API](api.md#endpoints) and ![Pic](img.png).'
      recordInternalCopy('C:/ws/docs/a/source.md', copied)

      expect(dispatchPaste(view, copied)).toBe(true)
      expect(view.state.doc.toString()).toBe(
        'Read [API](../a/api.md#endpoints) and ![Pic](../a/img.png).',
      )
      expect(onRebased).toHaveBeenCalledTimes(1)
      expect(onRebased).toHaveBeenCalledWith(2)

      // Single undo reverts the entire rebased paste.
      undo(view)
      expect(view.state.doc.toString()).toBe('')

      // Pasting inside a fenced code block never rebases (CodeMirror pastes verbatim).
      view.dispatch({
        changes: { from: 0, to: 0, insert: '```md\n\n```' },
        selection: { anchor: 6 },
      })
      dispatchPaste(view, copied)
      expect(view.state.doc.toString()).toContain(
        'Read [API](api.md#endpoints) and ![Pic](img.png).',
      )
      expect(onRebased).toHaveBeenCalledTimes(1)
    } finally {
      view.destroy()
    }

    // Read-only view never rebases.
    const roParent = document.createElement('div')
    document.body.append(roParent)
    const roView = new EditorView({
      state: createState('', [
        EditorState.readOnly.of(true),
        pasteRebaseContext.of({ path: () => 'C:/ws/docs/b/target.md', onRebased }),
      ]),
      parent: roParent,
    })
    try {
      dispatchPaste(roView, 'See [API](api.md).')
      expect(roView.state.doc.toString()).toBe('')
    } finally {
      roView.destroy()
    }
  })
})
