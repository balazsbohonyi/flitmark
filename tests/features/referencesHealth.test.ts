// @vitest-environment jsdom
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { documentOfTab, followerOfTab, openPath, resetDocuments } from '@/documents/store'
import ReferencesPanel from '@/features/references/ReferencesPanel.vue'
import {
  checkWorkspaceLinks,
  findFileReferences,
  followActiveTab,
  linkHealthState,
  referencesMode,
  referencesState,
  resetReferences,
  setFollowActiveTab,
  watchLiveBacklinks,
} from '@/features/references/store'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'
import { resetWorkbench, selectTab } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

describe('ISC-1770 & ISC-1771: Live Backlinks and Check Workspace Links', () => {
  let host: MockHost

  const INDEX = 'C:/ws/index.md'
  const API = 'C:/ws/api.md'
  const ORPHAN = 'C:/ws/orphan.md'

  beforeEach(async () => {
    resetWorkbench()
    resetDocuments()
    resetSidebar()
    resetReferences()
    resetTree()
    host = createMockHost({
      roots: ['C:/ws'],
      files: {
        [INDEX]:
          '# Index\n\nSee [API](api.md#endpoints), [Missing](gone.md), and [Bad Anchor](api.md#nope).\n',
        [API]: '# API\n\n## Endpoints\n\nBack to [Index](index.md).\n',
        [ORPHAN]: '# Orphan\n\nNothing links here.\n',
      },
    })
    setHost(host)
    await restoreWorkspace([])
  })

  afterEach(() => {
    setHost(undefined)
    document.body.replaceChildren()
  })

  it('follows the active tab live when Follow active tab is toggled on and persists preference', async () => {
    const indexTab = await openPath(INDEX)
    const apiTab = await openPath(API)
    selectTab(indexTab)
    await findFileReferences(INDEX)
    expect(referencesState.value?.target).toBe(INDEX)

    const stop = watchLiveBacklinks()
    try {
      setFollowActiveTab(true)
      expect(followActiveTab.value).toBe(true)
      expect(localStorage.getItem('flitmark:references-follow')).toBe('1')

      // Switching active tab updates backlinks automatically to API.
      selectTab(apiTab)
      await nextTick()
      await settle()
      expect(referencesState.value?.target).toBe(API)
      expect(referencesState.value?.phase).toBe('done')
      if (referencesState.value?.phase === 'done') {
        expect(referencesState.value.found.references.map((r) => r.path)).toEqual([INDEX, INDEX])
      }
    } finally {
      stop()
    }
  })

  it('renders Check Workspace Links grouped by file with clickable broken links and collapsible Orphans', async () => {
    await checkWorkspaceLinks()
    expect(referencesMode.value).toBe('health')
    expect(linkHealthState.value?.phase).toBe('done')
    showSidebar('references')

    const root = document.createElement('div')
    document.body.append(root)
    const app = tooltipApp(ReferencesPanel)
    app.mount(root)
    try {
      await nextTick()
      const summary = root.querySelector('[data-link-health-summary]')?.textContent?.trim() ?? ''
      expect(summary).toContain('2 broken links')
      expect(summary).toContain('1 orphan')

      const brokenRows = [...root.querySelectorAll<HTMLButtonElement>('[data-broken-link]')]
      expect(brokenRows.length).toBe(2)
      expect(brokenRows.map((r) => r.textContent)).toEqual([
        expect.stringContaining('Missing file'),
        expect.stringContaining('Missing heading #nope'),
      ])

      // Clicking a broken link opens the file and reveals its line.
      brokenRows[0]?.click()
      await settle()
      const tab = await openPath(INDEX)
      expect(documentOfTab(tab)?.path).toBe(INDEX)
      expect(followerOfTab(tab)?.state.selection.main.head).toBeGreaterThan(0)

      // Orphans section starts collapsed and expands on click.
      expect(root.querySelectorAll('[data-orphan-file]').length).toBe(0)
      root.querySelector<HTMLButtonElement>('[data-orphans-toggle]')?.click()
      await nextTick()
      const orphans = [...root.querySelectorAll<HTMLButtonElement>('[data-orphan-file]')]
      expect(orphans.length).toBe(1)
      expect(orphans[0]?.textContent).toContain('orphan.md')
    } finally {
      app.unmount()
    }
  })
})
