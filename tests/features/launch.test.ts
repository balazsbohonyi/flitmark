// @vitest-environment jsdom
/**
 * Files and folders given at launch (P10-T1), from the page's side: ISC-1551 (the session first,
 * then the file as the active tab), ISC-1552 (a folder) and ISC-1554's toast. Rust's half is
 * `pnpm test:rust launch_`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetDocuments } from '@/documents/store'
import { restoreOnStart } from '@/documents/session'
import { openLaunched, watchLaunches } from '@/features/launch'
import { resetTree, workspaceRoots } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { parseLaunchedItems } from '@/platform/workspace'
import { resetSidebar, restoreSidebar, sidebarVisible } from '@/workbench/sidebar'
import { findPane } from '@/workbench/splitTree'
import { resetWorkbench, tabTitle, workbenchLayout } from '@/workbench/store'
import { toasts } from '../helpers/toasts'

const settle = async (): Promise<void> => {
  for (let round = 0; round < 6; round++) await new Promise((resolve) => setTimeout(resolve, 0))
}

let host: MockHost

const pane = () => findPane(workbenchLayout.value, workbenchLayout.value.activePane)
const titles = (): string[] => (pane()?.tabs ?? []).map((tab) => tabTitle(tab))
const active = (): string => tabTitle(pane()?.activeTab ?? '')

beforeEach(() => {
  resetWorkbench()
  resetDocuments()
  resetTree()
  resetSidebar()
  host = createMockHost({
    files: { '/in/a.md': '# a', '/in/b.md': '# b', '/in/c.txt': 'c', '/notes/x.md': 'x' },
  })
  setHost(host)
})

afterEach(() => {
  resetWorkbench()
  resetDocuments()
  resetTree()
  resetSidebar()
  setHost(undefined)
})

describe('a cold launch', () => {
  it('opens the file after the session is back, as the active tab', async () => {
    const order: string[] = []
    const loadSession = host.loadSession.bind(host)
    const takeLaunches = host.takeLaunches.bind(host)
    host.loadSession = () => {
      order.push('session')
      return loadSession()
    }
    host.takeLaunches = () => {
      order.push('launch')
      return takeLaunches()
    }
    host.simulateLaunch(['/in/a.md', '/in/b.md'])
    await restoreOnStart(openLaunched)
    expect(order).toEqual(['session', 'launch'])
    expect(titles()).toEqual(['a.md', 'b.md'])
    expect(active()).toBe('b.md')
  })

  it('still opens the file, and says so, when the session cannot be read', async () => {
    host.loadSession = () => Promise.reject(new Error('broken'))
    host.simulateLaunch(['/in/a.md'])
    await restoreOnStart(openLaunched)
    await settle()
    expect(active()).toBe('a.md')
    expect(toasts.messages.join()).toContain('Could not restore the last session')
  })

  it('changes nothing with no path', async () => {
    await restoreOnStart(openLaunched)
    expect(titles()).toEqual([])
  })
})

describe('a later launch', () => {
  it('opens its files beside the tabs there are, and focuses one already open', async () => {
    await watchLaunches()
    host.simulateLaunch(['/in/a.md'])
    host.simulateLaunch(['/in/b.md'])
    host.simulateLaunch(['/in/c.txt'])
    await settle()
    expect(titles()).toEqual(['a.md', 'b.md', 'c.txt'])
    host.simulateLaunch(['/in/a.md'])
    await settle()
    expect(titles()).toEqual(['a.md', 'b.md', 'c.txt'])
    expect(active()).toBe('a.md')
  })

  it('is not lost when it comes before the page listens', async () => {
    host.simulateLaunch(['/in/a.md'])
    await watchLaunches()
    await settle()
    expect(titles()).toEqual(['a.md'])
  })

  it('shows a folder in the sidebar, even when the sidebar was hidden', async () => {
    restoreSidebar(false, 'search')
    await watchLaunches()
    host.simulateLaunch(['/notes'])
    await settle()
    expect(workspaceRoots.value).toEqual(['/notes'])
    expect(sidebarVisible.value).toBe(true)
  })

  it('names a refused path in a toast and opens the rest', async () => {
    await watchLaunches()
    host.simulateLaunch(['\\\\host\\share\\a.md', '/in/a.md', '/in/gone.md'])
    await settle()
    expect(titles()).toEqual(['a.md'])
    const said = toasts.messages.join('\n')
    expect(said).toContain('\\\\host\\share\\a.md: access to network paths is not allowed')
    expect(said).toContain('/in/gone.md: the file or folder was not found')
  })
})

describe('the answer of launch_take', () => {
  it('is checked before it is used', () => {
    expect(parseLaunchedItems([{ path: 'a', kind: 'file' }])).toEqual([{ path: 'a', kind: 'file' }])
    for (const bad of [
      null,
      [1],
      [{ path: 'a', kind: 'other' }],
      [{ path: 'a', kind: 'refused' }],
    ]) {
      expect(() => parseLaunchedItems(bad)).toThrow()
    }
  })
})
