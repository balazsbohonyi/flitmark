/** P9.3-T90, ISC-1504: which restored carets count as never placed. */
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildSnapshot, resetSession, restoreSession } from '@/documents/session'
import { documentOfTab, followerOfTab, openPath, resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { allTabs } from '@/workbench/splitTree'
import { resetWorkbench, workbenchLayout } from '@/workbench/store'

const TEXT = '---\ntitle: a\n---\n\nbody text\n'
const LANDING = TEXT.indexOf('\n\nbody') + 1
const PATHS = ['a', 'b', 'c', 'd'].map((name) => `C:/notes/${name}.md`)

function fresh(session: string | null = null): void {
  resetSession()
  resetDocuments()
  resetWorkbench()
  const host = createMockHost({ files: Object.fromEntries(PATHS.map((path) => [path, TEXT])) })
  host.session = session
  setHost(host)
}
beforeEach(() => {
  fresh()
})
afterEach(() => {
  resetSession()
  resetDocuments()
  resetWorkbench()
  setHost(undefined)
})

it('moves only a caret saved at the very start', async () => {
  const carets: [number, number][] = [
    [0, 0],
    [6, 6],
    [TEXT.length, TEXT.length],
    [0, 10],
  ]
  for (const [i, path] of PATHS.entries()) {
    const [anchor, head] = carets[i]!
    followerOfTab(await openPath(path))?.dispatch({ selection: { anchor, head } })
  }
  fresh(buildSnapshot())
  await restoreSession()
  const restored = allTabs(workbenchLayout.value).map((tab) => documentOfTab(tab)?.caretOf(tab))
  expect(restored).toEqual([
    { anchor: LANDING, head: LANDING },
    { anchor: 6, head: 6 },
    { anchor: TEXT.length, head: TEXT.length },
    { anchor: 0, head: 10 },
  ])
})
