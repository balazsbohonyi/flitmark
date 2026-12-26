// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { followerOfTab, openInActivePane, resetDocuments } from '@/documents/store'
import { copyHeadingLink, formatHeadingLink } from '@/features/outline/copyLink'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { resetWorkbench } from '@/workbench/store'

let host: MockHost

beforeEach(async () => {
  resetWorkbench()
  resetDocuments()
  resetTree()
  host = createMockHost({
    roots: ['/ws'],
    files: {
      '/ws/docs/my guide.md': [
        '# **Setup**',
        'First setup.',
        '',
        '## Setup',
        'Second setup body.',
      ].join('\n'),
    },
  })
  setHost(host)
  await restoreWorkspace([])
})

afterEach(() => {
  resetWorkbench()
  resetDocuments()
  resetTree()
  setHost(undefined)
})

describe('ISC-1745: Copy Link to Heading and Copy Relative Link to Heading', () => {
  it('formats same-file and relative heading links with safe Markdown encoding', () => {
    expect(formatHeadingLink('Hello World', 'hello-world')).toBe('[Hello World](#hello-world)')
    expect(formatHeadingLink('Setup', 'setup-1', 'docs/guide.md')).toBe(
      '[Setup](docs/guide.md#setup-1)',
    )
    expect(formatHeadingLink('Setup', 'setup-1', 'docs/my guide.md')).toBe(
      '[Setup](<docs/my guide.md#setup-1>)',
    )
  })

  it('copies the deduplicated heading link at caret and at a specific outline index', async () => {
    const tab = await openInActivePane('/ws/docs/my guide.md')
    const follower = followerOfTab(tab)!
    // Place caret on line 5 (under the second Setup heading -> #setup-1).
    follower.dispatch({ selection: { anchor: follower.state.doc.line(5).from } })

    expect(await copyHeadingLink({ relative: false })).toBe(true)
    expect(host.clipboardText).toBe('[Setup](#setup-1)')

    expect(await copyHeadingLink({ relative: true })).toBe(true)
    expect(host.clipboardText).toBe('[Setup](<docs/my guide.md#setup-1>)')

    // Copy by explicit outline index (0 -> first Setup heading -> #setup).
    expect(await copyHeadingLink({ index: 0, relative: false })).toBe(true)
    expect(host.clipboardText).toBe('[Setup](#setup)')
  })
})
