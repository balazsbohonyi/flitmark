// @vitest-environment jsdom
/**
 * Folder search scoping from sidebar selection (P9.3-T70, ISC-1426 to ISC-1428):
 * opening Search via Ctrl+Shift+F (`showSearch`) or switching to the Search panel scopes
 * `files to include` to the selected folder row, the selected file's workspace root, or all
 * workspace roots when nothing is selected, while keeping `findInFolder(path, root)` intact.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetDocuments } from '@/documents/store'
import {
  filtersOpen,
  findInFolder,
  resetSearch,
  runSearch,
  searchOptions,
  setSearchOptions,
  showSearch,
} from '@/features/search/store'
import { openFolderRow, resetTree, restoreWorkspace, select } from '@/features/tree/store'
import { setHost, type SearchRequest } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import ActivityBar from '@/shell/ActivityBar.vue'
import SidebarFrame from '@/shell/SidebarFrame.vue'
import { resetFind } from '@/workbench/find'
import { resetSidebar, showSidebar, sidebarPanel } from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'

class FakeObserver {
  observe = (): undefined => undefined
  unobserve = (): undefined => undefined
  disconnect = (): undefined => undefined
}
Object.assign(globalThis, { ResizeObserver: FakeObserver })

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

const SINGLE_FILES: Record<string, string> = {
  '/work/a.md': 'needle in root\n',
  '/work/notes/b.md': 'needle in notes\n',
  '/work/notes/sub/c.md': 'needle in sub\n',
  '/work/docs/d.md': 'needle in docs\n',
}

const MULTI_FILES: Record<string, string> = {
  '/alpha/a.md': 'needle in alpha\n',
  '/alpha/docs/b.md': 'needle in alpha docs\n',
  '/beta/c.md': 'needle in beta\n',
  '/beta/notes/d.md': 'needle in beta notes\n',
}

let host: MockHost
let mounted: { app: App; root: HTMLElement } | undefined

async function startWorkspace(
  files: Record<string, string>,
  roots: readonly string[],
): Promise<void> {
  host = createMockHost({ files, roots: [...roots] })
  setHost(host)
  await restoreWorkspace([])
  await flush()
}

function mountSidebar(): void {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(TooltipProvider, { delayDuration: 0 }, () => [h(ActivityBar), h(SidebarFrame)]),
  })
  app.mount(root)
  mounted = { app, root }
}

beforeEach(() => {
  resetTree()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  resetSearch()
  resetFind()
})

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  setHost(undefined)
  resetTree()
  resetSearch()
})

describe('folder row selected (ISC-1426)', () => {
  it('scopes to the selected subfolder in a single-root workspace and opens filters', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    select('/work/notes', '/work')

    showSearch()

    expect(sidebarPanel.value).toBe('search')
    expect(searchOptions.value.include).toBe('./notes')
    expect(filtersOpen.value).toBe(true)
  })

  it('scopes to a nested selected subfolder in a single-root workspace', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    await openFolderRow('/work/notes', '/work')
    select('/work/notes/sub', '/work')

    showSearch()

    expect(searchOptions.value.include).toBe('./notes/sub')
    expect(filtersOpen.value).toBe(true)
  })

  it('scopes to empty when the single workspace root itself is selected', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    select('/work', '/work')

    showSearch()

    expect(searchOptions.value.include).toBe('')
    expect(filtersOpen.value).toBe(false)
  })

  it('scopes to ./RootName/sub when a subfolder is selected in a multi-root workspace', async () => {
    await startWorkspace(MULTI_FILES, ['/alpha', '/beta'])
    select('/alpha/docs', '/alpha')

    showSearch()

    expect(searchOptions.value.include).toBe('./alpha/docs')
    expect(filtersOpen.value).toBe(true)
  })

  it('scopes to ./RootName when a root folder is selected in a multi-root workspace', async () => {
    await startWorkspace(MULTI_FILES, ['/alpha', '/beta'])
    select('/beta', '/beta')

    showSearch()

    expect(searchOptions.value.include).toBe('./beta')
    expect(filtersOpen.value).toBe(true)
  })
})

describe('file row selected (ISC-1427)', () => {
  it('scopes to empty in a single-root workspace when a file row is selected', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    await openFolderRow('/work/notes', '/work')
    setSearchOptions({ include: './notes' })
    select('/work/notes/b.md', '/work')

    showSearch()

    expect(searchOptions.value.include).toBe('')
    expect(filtersOpen.value).toBe(false)
  })

  it('scopes to ./RootName and opens filters in a multi-root workspace when a file row is selected', async () => {
    await startWorkspace(MULTI_FILES, ['/alpha', '/beta'])
    await openFolderRow('/alpha/docs', '/alpha')
    select('/alpha/docs/b.md', '/alpha')

    showSearch()

    expect(searchOptions.value.include).toBe('./alpha')
    expect(filtersOpen.value).toBe(true)
  })
})

describe('nothing selected (ISC-1428)', () => {
  it('clears include to search all workspace roots when nothing is selected', async () => {
    await startWorkspace(MULTI_FILES, ['/alpha', '/beta'])
    setSearchOptions({ include: './alpha/docs' })
    select(null)

    showSearch()

    expect(searchOptions.value.include).toBe('')
  })
})

describe('switching to Search from the sidebar and findInFolder interaction', () => {
  it('applies sidebar folder scope when clicking the Search icon in ActivityBar', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    mountSidebar()
    await flush()

    select('/work/notes', '/work')
    document.querySelector<HTMLElement>('[data-sidebar-tab="search"]')?.click()
    await flush()

    expect(sidebarPanel.value).toBe('search')
    expect(searchOptions.value.include).toBe('./notes')
    expect(filtersOpen.value).toBe(true)
  })

  it('applies workspace root scope when switching via showSidebar("search") with a file selected in multi-root', async () => {
    await startWorkspace(MULTI_FILES, ['/alpha', '/beta'])
    select('/beta/c.md', '/beta')

    showSidebar('search')

    expect(sidebarPanel.value).toBe('search')
    expect(searchOptions.value.include).toBe('./beta')
    expect(filtersOpen.value).toBe(true)
  })

  it('preserves explicit findInFolder(path, root) scope without being overwritten by sidebar selection', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    select('/work/a.md', '/work')

    findInFolder('/work/docs', '/work')

    expect(sidebarPanel.value).toBe('search')
    expect(searchOptions.value.include).toBe('./docs')
    expect(filtersOpen.value).toBe(true)
  })

  it('updates scope cleanly when a query is already entered and Search is re-triggered', async () => {
    await startWorkspace(SINGLE_FILES, ['/work'])
    const requests: SearchRequest[] = []
    const real = host.searchFolders.bind(host)
    host.searchFolders = (request, buffers, onBatch) => {
      requests.push(request)
      return real(request, buffers, onBatch)
    }

    setSearchOptions({ query: 'needle' })
    await runSearch()
    expect(requests.at(-1)?.include).toBe('')

    select('/work/docs', '/work')
    showSearch()
    expect(searchOptions.value.query).toBe('needle')
    expect(searchOptions.value.include).toBe('./docs')
    expect(filtersOpen.value).toBe(true)

    await runSearch()
    expect(requests.at(-1)?.include).toBe('./docs')
  })
})
