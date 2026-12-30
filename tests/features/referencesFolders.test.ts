// @vitest-environment jsdom
// ISC-1841 and ISC-1842: the References panel when the workspace gets other folders, and the line
// that shows while it works.
import { nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openPath, resetDocuments } from '@/documents/store'
import ReferencesPanel from '@/features/references/ReferencesPanel.vue'
import {
  checkWorkspaceLinks,
  findFileReferences,
  healthFolderFilter,
  healthWorkspaceFilter,
  linkHealthState,
  referencesMode,
  referencesState,
  resetReferences,
  setReferencesMode,
} from '@/features/references/store'
import {
  removeRootFolder,
  resetTree,
  restoreWorkspace,
  showLaunchedRoot,
  workspaceRoots,
} from '@/features/tree/store'
import { setHost, type FilesRead, type ReferencesFound, type WorkspaceLinkHealth } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'

const OLD = 'C:/old'
const NEW = 'C:/new'

let host: MockHost
let root: HTMLElement
let app: App | undefined
/** What the next check or search waits for, when a test holds it back. */
let gate: Promise<void> | null
let checks: string[][]
let searches: string[]
/** Says how far the last check or search is. */
let tell: ((step: FilesRead) => void) | undefined

const text = (selector: string): string | undefined =>
  root.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim()
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

/** Holds back the answers until the returned function is called. */
function hold(): () => void {
  let release: () => void = () => undefined
  gate = new Promise((resolve) => {
    release = () => {
      gate = null
      resolve()
    }
  })
  return release
}

/** One broken link and one orphan file per open folder, so an answer says what it was made from. */
const healthOf = (roots: readonly string[]): WorkspaceLinkHealth => ({
  broken: roots.map((path) => ({
    path: `${path}/a.md`,
    line: 3,
    column: 0,
    target: `gone-from-${path.slice(3)}.md`,
    kind: 'missing-file' as const,
    reason: 'Missing file',
  })),
  orphans: roots.map((path) => `${path}/lonely.md`),
  scannedFiles: roots.length,
  truncated: false,
})

function draw(): void {
  root = document.createElement('div')
  document.body.append(root)
  app = tooltipApp(ReferencesPanel)
  app.mount(root)
}

/** Another list in the sidebar, which takes the panel off the page. */
function leave(): void {
  showSidebar('folders')
  app?.unmount()
  app = undefined
}

function comeBack(): void {
  showSidebar('references')
  draw()
}

beforeEach(async () => {
  resetWorkbench()
  resetDocuments()
  resetSidebar()
  resetReferences()
  resetTree()
  gate = null
  checks = []
  searches = []
  host = createMockHost({
    roots: [OLD],
    files: { [`${OLD}/a.md`]: '# A\n', [`${NEW}/a.md`]: '# A\n', [`${NEW}/b.md`]: '# B\n' },
  })
  host.checkWorkspaceLinks = async (_buffers, _check, onProgress) => {
    tell = onProgress
    const roots = [...workspaceRoots.value]
    checks.push(roots)
    await gate
    return healthOf(roots)
  }
  host.findReferences = async (path, _buffers, _search, onProgress): Promise<ReferencesFound> => {
    tell = onProgress
    const roots = [...workspaceRoots.value]
    searches.push(path)
    await gate
    return {
      references: roots.map((from) => ({ path: `${from}/b.md`, line: 1, column: 0, text: from })),
      files: roots.length,
      scanned: roots.length,
      truncated: false,
      skipped: [],
    }
  }
  setHost(host)
  await restoreWorkspace([])
  await nextTick()
})

afterEach(() => {
  app?.unmount()
  app = undefined
  setHost(undefined)
  document.body.replaceChildren()
})

describe('ISC-1841: the lists are of the folders that are open now', () => {
  it('a folder that goes while the panel is not shown takes its links with it', async () => {
    await openPath(`${NEW}/b.md`)
    await checkWorkspaceLinks()
    leave()
    await removeRootFolder(OLD)
    showLaunchedRoot(NEW)
    await nextTick()
    expect(linkHealthState.value).toBeNull()
    expect(checks).toHaveLength(1)
    const release = hold()
    comeBack()
    await nextTick()
    // Checked again without being asked, and nothing of the old folder shows meanwhile.
    expect(root.textContent).not.toContain('gone-from-old')
    expect(root.querySelector('[data-health-count="broken"]')).toBeNull()
    await settle()
    expect(checks).toEqual([[OLD], [NEW]])
    release()
    await settle()
    expect(root.textContent).toContain('gone-from-new')
    expect(text('[data-health-count="broken"]')).toBe('1')
    expect(text('[data-link-health-summary]')).toBe('1 broken link in 1 file · 1 orphan')
  })

  it('checks again at once when it is on screen, without the old list, and drops a late answer', async () => {
    const release = hold()
    const late = checkWorkspaceLinks()
    draw()
    await settle()
    showLaunchedRoot(NEW)
    showSidebar('references')
    await nextTick()
    expect(linkHealthState.value).toEqual({ phase: 'scanning', last: null })
    await settle()
    release()
    await late
    await settle()
    expect(checks).toEqual([[OLD], [OLD, NEW]])
    expect(text('[data-health-count="broken"]')).toBe('2')
  })

  it('an answer that comes after its folder went is not kept for later', async () => {
    const release = hold()
    const late = [findFileReferences(`${OLD}/a.md`), checkWorkspaceLinks()]
    await settle()
    leave()
    await removeRootFolder(OLD)
    await nextTick()
    release()
    await Promise.all(late)
    expect(linkHealthState.value).toBeNull()
    expect(referencesState.value).toBeNull()
  })

  it('the filter on a folder that is gone goes too, also while the panel is not shown', async () => {
    await checkWorkspaceLinks()
    healthWorkspaceFilter.value = OLD
    healthFolderFilter.value = 'docs'
    leave()
    showLaunchedRoot(NEW)
    await nextTick()
    expect(healthWorkspaceFilter.value).toBe(OLD)
    await removeRootFolder(OLD)
    await nextTick()
    expect(healthWorkspaceFilter.value).toBe('all')
    expect(healthFolderFilter.value).toBe('')
  })

  it('Backlinks asks again about the same note once it is shown', async () => {
    await openPath(`${NEW}/b.md`)
    await findFileReferences(`${OLD}/a.md`)
    leave()
    showLaunchedRoot(NEW)
    await nextTick()
    expect(searches).toHaveLength(1)
    comeBack()
    await settle()
    expect(searches).toEqual([`${OLD}/a.md`, `${OLD}/a.md`])
    expect(text('[data-references-summary]')).toBe('2 links in 2 files')
  })

  it('Backlinks of a note whose folder is gone gives way to those of the active tab', async () => {
    showLaunchedRoot(NEW)
    await openPath(`${NEW}/b.md`)
    await findFileReferences(`${OLD}/a.md`)
    leave()
    await removeRootFolder(OLD)
    await nextTick()
    expect(referencesState.value).toBeNull()
    comeBack()
    await settle()
    expect(searches).toEqual([`${OLD}/a.md`, `${NEW}/b.md`])
  })

  it.each([true, false])(
    'Backlinks of a file outside every folder stays about that file (panel shown: %s)',
    async (shown) => {
      await openPath(`${OLD}/a.md`)
      await findFileReferences('C:/loose/note.md')
      if (shown) draw()
      else leave()
      showLaunchedRoot(NEW)
      if (shown) showSidebar('references')
      await nextTick()
      if (!shown) comeBack()
      await settle()
      expect(searches).toEqual(['C:/loose/note.md', 'C:/loose/note.md'])
      expect(text('[data-references-summary]')).toBe('2 links in 2 files')
    },
  )

  it('Backlinks on screen turns to the active tab when the folder of its note goes', async () => {
    showLaunchedRoot(NEW)
    await openPath(`${NEW}/b.md`)
    await findFileReferences(`${OLD}/a.md`)
    draw()
    await removeRootFolder(OLD)
    await settle()
    expect(searches).toEqual([`${OLD}/a.md`, `${NEW}/b.md`])
    expect(text('[data-references-summary]')).toBe('1 link in 1 file')
  })

  it('says so when the active tab is of a folder that is gone', async () => {
    await openPath(`${OLD}/a.md`)
    showLaunchedRoot(NEW)
    await removeRootFolder(OLD)
    host.findReferences = () =>
      Promise.reject(
        Object.assign(new Error('access to a.md is not allowed'), { kind: 'not-allowed' }),
      )
    comeBack()
    await settle()
    expect(text('[data-references-summary]')).toBe('This file is not in a workspace folder.')
  })

  it('the view that is not on screen waits until it is chosen', async () => {
    showLaunchedRoot(NEW)
    await findFileReferences(`${NEW}/a.md`)
    await checkWorkspaceLinks()
    draw()
    await removeRootFolder(OLD)
    await settle()
    expect(checks).toHaveLength(2)
    expect(searches).toHaveLength(1)
    setReferencesMode('backlinks')
    await settle()
    expect(searches).toHaveLength(2)
    expect(text('[data-references-summary]')).toBe('1 link in 1 file')
  })
})

describe('ISC-1842: a line moves while the links are read', () => {
  it('in Link Health and in Backlinks, until the answer is there', async () => {
    let release = hold()
    void checkWorkspaceLinks()
    draw()
    await nextTick()
    const bar = root.querySelector('[data-link-health-progress]')
    expect(bar?.getAttribute('role')).toBe('progressbar')
    expect(bar?.getAttribute('aria-label')).toBe('Checking workspace links')
    release()
    await settle()
    expect(root.querySelector('[role="progressbar"]')).toBeNull()
    release = hold()
    void findFileReferences(`${OLD}/a.md`)
    await nextTick()
    expect(referencesMode.value).toBe('backlinks')
    expect(root.querySelector('[data-references-progress]')).not.toBeNull()
    release()
    await settle()
    expect(root.querySelector('[role="progressbar"]')).toBeNull()
  })

  it('says how many files it went through, and keeps the last list meanwhile', async () => {
    await checkWorkspaceLinks()
    draw()
    let release = hold()
    void checkWorkspaceLinks()
    await settle()
    expect(text('[data-link-health-summary]')).toBe('Checking...')
    const old = tell
    tell?.({ read: 3200, files: 6000 })
    await nextTick()
    expect(text('[data-link-health-summary]')).toBe('Checking, 3,200 of 6,000 files')
    expect(text('[data-health-count="broken"]')).toBe('1')
    release()
    await settle()
    old?.({ read: 5000, files: 6000 })
    await nextTick()
    expect(text('[data-link-health-summary]')).toBe('1 broken link in 1 file · 1 orphan')
    release = hold()
    void findFileReferences(`${OLD}/a.md`)
    await settle()
    tell?.({ read: 40, files: 1000 })
    await nextTick()
    expect(text('[data-references-summary]')).toBe('Searching, 40 of 1,000 files')
    release()
    await settle()
    // A search that keeps its list says nothing.
    release = hold()
    void findFileReferences(`${OLD}/a.md`, { silent: true })
    await settle()
    tell?.({ read: 40, files: 1000 })
    await nextTick()
    expect(text('[data-references-summary]')).toBe('1 link in 1 file')
    release()
    await settle()
  })

  it('and not for a search that follows the typing and keeps its list', async () => {
    await findFileReferences(`${OLD}/a.md`)
    draw()
    const release = hold()
    void findFileReferences(`${OLD}/a.md`, { silent: true })
    await nextTick()
    expect(root.querySelector('[role="progressbar"]')).toBeNull()
    release()
    await settle()
  })
})
