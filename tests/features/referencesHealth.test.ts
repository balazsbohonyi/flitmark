// @vitest-environment jsdom
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { documentOfTab, followerOfTab, openPath, resetDocuments } from '@/documents/store'
import ReferencesPanel from '@/features/references/ReferencesPanel.vue'
import {
  foldersInWorkspace,
  isUnderFolder,
  isUnderWorkspace,
  joinWorkspacePath,
  matchesWildcard,
  splitFolderInput,
} from '@/features/references/filter'
import {
  checkWorkspaceLinks,
  findFileReferences,
  followActiveTab,
  healthFolderFilter,
  healthSearchQuery,
  healthWorkspaceFilter,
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

describe('ISC-1796: wildcard and workspace/folder filtering helpers', () => {
  it('matches simple * and ? wildcards case-insensitively without interpreting regex syntax', () => {
    expect(matchesWildcard('docs/api-v2.md', '')).toBe(true)
    expect(matchesWildcard('docs/api-v2.md', '*.md')).toBe(true)
    expect(matchesWildcard('docs/api-v2.md', 'api-v?.md')).toBe(true)
    expect(matchesWildcard('docs/api-v2.md', 'API*V2')).toBe(true)
    expect(matchesWildcard('docs/api-v2.md', 'guide*')).toBe(false)
    // Regex metacharacters are treated literally, never throwing or matching regex patterns.
    expect(matchesWildcard('docs/[draft]+(1).md', '[draft]+(1)')).toBe(true)
    expect(matchesWildcard('docs/draft.md', '[draft]+')).toBe(false)
  })

  it('scopes paths by workspace root and in-workspace folder and extracts sorted folder lists', () => {
    expect(isUnderWorkspace('C:/ws1/docs/a.md', 'C:/ws1')).toBe(true)
    expect(isUnderWorkspace('C:/ws2/docs/a.md', 'C:/ws1')).toBe(false)
    expect(isUnderFolder('C:/ws1/docs/sub/a.md', 'C:/ws1', 'docs')).toBe(true)
    expect(isUnderFolder('C:/ws1/docs/sub/a.md', 'C:/ws1', 'docs/sub')).toBe(true)
    expect(isUnderFolder('C:/ws1/notes/a.md', 'C:/ws1', 'docs')).toBe(false)
    expect(
      foldersInWorkspace(
        ['C:/ws1/docs/sub/a.md', 'C:/ws1/docs/b.md', 'C:/ws1/root.md', 'C:/ws2/other/c.md'],
        'C:/ws1',
      ),
    ).toEqual(['docs', 'docs/sub'])
    expect(splitFolderInput('')).toEqual({ parent: '', prefix: '' })
    expect(splitFolderInput('docs')).toEqual({ parent: '', prefix: 'docs' })
    expect(splitFolderInput('docs/')).toEqual({ parent: 'docs', prefix: '' })
    expect(splitFolderInput('docs\\sub\\ap')).toEqual({ parent: 'docs/sub', prefix: 'ap' })
    expect(joinWorkspacePath('C:\\ws1', 'docs/sub')).toBe('C:\\ws1\\docs\\sub')
    expect(joinWorkspacePath('/ws1', 'docs/sub')).toBe('/ws1/docs/sub')
  })
})

describe('ISC-1770, ISC-1771, ISC-1793..1796: Live Backlinks and Link Health UI', () => {
  let host: MockHost

  const INDEX = 'C:/ws/index.md'
  const API = 'C:/ws/docs/api.md'
  const ORPHAN = 'C:/ws/orphan.md'
  const OTHER_BROKEN = 'C:/ws2/notes/broken.md'
  const OTHER_ORPHAN = 'C:/ws2/alone.md'
  const RUST_FILE = 'C:/ws/main.rs'

  beforeEach(async () => {
    resetWorkbench()
    resetDocuments()
    resetSidebar()
    resetReferences()
    resetTree()
    host = createMockHost({
      roots: ['C:/ws', 'C:/ws2'],
      files: {
        [INDEX]:
          '# Index\n\nSee [API](docs/api.md#endpoints), [Missing](gone.md), and [Bad Anchor](docs/api.md#nope).\n',
        [API]: '# API\n\n## Endpoints\n\nBack to [Index](../index.md).\n',
        [ORPHAN]: '# Orphan\n\nNothing links here.\n',
        [OTHER_BROKEN]: '# Other\n\nSee [Missing2](missing2.md).\n',
        [OTHER_ORPHAN]: '# Alone\n\nUnlinked in ws2.\n',
        [RUST_FILE]: 'fn main() {}\n',
      },
    })
    setHost(host)
    await restoreWorkspace([])
  })

  afterEach(() => {
    setHost(undefined)
    document.body.replaceChildren()
  })

  it('follows the active tab live when Follow active tab is toggled on and styles active button with primary bg', async () => {
    const indexTab = await openPath(INDEX)
    const apiTab = await openPath(API)
    selectTab(indexTab)
    await findFileReferences(INDEX)
    expect(referencesState.value?.target).toBe(INDEX)

    const root = document.createElement('div')
    document.body.append(root)
    const app = tooltipApp(ReferencesPanel)
    app.mount(root)
    try {
      await nextTick()
      const followBtn = root.querySelector<HTMLButtonElement>('[data-references-follow]')!
      expect(followBtn.className).not.toContain('bg-primary')

      // Tabs render with icons.
      expect(root.querySelector('[data-references-mode="backlinks"] svg')).not.toBeNull()
      expect(root.querySelector('[data-references-mode="health"] svg')).not.toBeNull()

      setFollowActiveTab(true)
      await nextTick()
      expect(followActiveTab.value).toBe(true)
      expect(localStorage.getItem('flitmark:references-follow')).toBe('1')
      expect(followBtn.className).toContain('bg-primary')
      expect(followBtn.className).toContain('text-primary-foreground')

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
      app.unmount()
    }
  })

  it('auto-switches to Link Health when opening References on a non-Markdown or empty tab (ISC-1793)', async () => {
    const rsTab = await openPath(RUST_FILE)
    selectTab(rsTab)
    showSidebar('references')

    const stop = watchLiveBacklinks()
    try {
      await nextTick()
      await settle()
      expect(referencesMode.value).toBe('health')
      expect(linkHealthState.value?.phase).toBe('done')

      // Switching back to Backlinks on a non-Markdown file shows a Markdown-only explanation.
      const root = document.createElement('div')
      document.body.append(root)
      const app = tooltipApp(ReferencesPanel)
      app.mount(root)
      try {
        root.querySelector<HTMLButtonElement>('[data-references-mode="backlinks"]')?.click()
        await nextTick()
        expect(root.querySelector('[data-backlinks-non-markdown]')?.textContent).toContain(
          'Markdown files only',
        )
      } finally {
        app.unmount()
      }
    } finally {
      stop()
    }
  })

  it('a newer check has a higher number, and the older one shows nothing (ISC-1828)', async () => {
    const real = host.checkWorkspaceLinks.bind(host)
    const asked: number[] = []
    let releaseOlder: (() => void) | undefined
    host.checkWorkspaceLinks = async (buffers, check) => {
      asked.push(check)
      if (asked.length > 1) return real(buffers, check)
      await new Promise<void>((resolve) => {
        releaseOlder = resolve
      })
      return null
    }
    try {
      const older = checkWorkspaceLinks()
      await settle()
      await checkWorkspaceLinks()
      const shown = linkHealthState.value
      expect(shown?.phase).toBe('done')
      releaseOlder?.()
      await older
      expect(linkHealthState.value).toBe(shown)
      expect(asked[1]).toBeGreaterThan(asked[0] ?? Infinity)
    } finally {
      host.checkWorkspaceLinks = real
    }
  })

  it('renders Broken Links / Orphan Files sub-tabs and filters by workspace, folder, and wildcards (ISC-1795, ISC-1796)', async () => {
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
      expect(root.querySelector('[data-health-count="broken"]')?.textContent?.trim()).toBe('3')
      expect(root.querySelector('[data-health-count="orphans"]')?.textContent?.trim()).toBe('3')

      const brokenRows = [...root.querySelectorAll<HTMLButtonElement>('[data-broken-link]')]
      expect(brokenRows.length).toBe(3)

      // Clicking a broken link opens the file and reveals its line.
      brokenRows[0]?.click()
      await settle()
      const tab = await openPath(INDEX)
      expect(documentOfTab(tab)?.path).toBe(INDEX)
      expect(followerOfTab(tab)?.state.selection.main.head).toBeGreaterThan(0)

      // Switch to Orphan Files sub-tab -> shows all orphans immediately.
      root.querySelector<HTMLButtonElement>('[data-health-tab="orphans"]')?.click()
      await nextTick()
      expect(root.querySelectorAll('[data-orphan-file]').length).toBe(3)

      // Filter by workspace C:/ws2 -> 1 broken link and 2 orphans (orphan2.md + notes/broken.md).
      healthWorkspaceFilter.value = 'C:/ws2'
      await nextTick()
      expect(root.querySelector('[data-health-count="broken"]')?.textContent?.trim()).toBe('1')
      expect(root.querySelector('[data-health-count="orphans"]')?.textContent?.trim()).toBe('2')

      // Focusing the folder input suggests direct child folders of C:/ws2 (via listDir).
      const folderInput = root.querySelector<HTMLInputElement>('[data-health-folder]')
      expect(folderInput).not.toBeNull()
      folderInput?.dispatchEvent(new FocusEvent('focus'))
      await settle()
      const suggestions = [...root.querySelectorAll<HTMLElement>('[data-folder-suggestion]')].map(
        (el) => el.dataset.folderSuggestion,
      )
      expect(suggestions).toContain('notes')

      // Filter by folder `notes` inside C:/ws2 -> 1 broken link, 1 orphan (notes/broken.md).
      healthFolderFilter.value = 'notes'
      await nextTick()
      expect(root.querySelector('[data-health-count="broken"]')?.textContent?.trim()).toBe('1')
      expect(root.querySelector('[data-health-count="orphans"]')?.textContent?.trim()).toBe('1')

      // Reset workspace/folder and test wildcard search on Broken Links sub-tab.
      healthWorkspaceFilter.value = 'all'
      healthFolderFilter.value = ''
      root.querySelector<HTMLButtonElement>('[data-health-tab="broken"]')?.click()
      await nextTick()
      healthSearchQuery.value = '*broken*'
      await nextTick()
      expect(root.querySelectorAll('[data-broken-link]').length).toBe(1)
      expect(root.querySelector('[data-broken-link]')?.textContent).toContain('missing2.md')
    } finally {
      app.unmount()
    }
  })
})
