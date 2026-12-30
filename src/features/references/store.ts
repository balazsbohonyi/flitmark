import { computed, ref, shallowRef, watch } from 'vue'
import { describe, errorKind, followerOfTab, openPath, watchDocuments } from '@/documents/store'
import { dirtyBuffers } from '@/features/links/rewrite'
import { workspaceRoots } from '@/features/tree/store'
import {
  getHost,
  type BrokenWorkspaceLink,
  type FilesRead,
  type Reference,
  type ReferencesFound,
  type WorkspaceLinkHealth,
} from '@/platform'
import { reportError } from '@/shell/toasts'
import { showSidebar, sidebarPanel, sidebarVisible } from '@/workbench/sidebar'
import { tabRecord } from '@/workbench/store'
import { activeTabId, tabPath } from '@/workbench/tabMenu'
import { isUnderWorkspace } from './filter'

/**
 * Find File References & Workspace Link Health: lists incoming links to one file (optionally
 * following the active tab live) and scans the open workspace for broken file links, broken
 * `#anchor` links, and orphan `.md` files inside the same sidebar panel (issue #79).
 */

export type ReferencesMode = 'backlinks' | 'health'
export type LinkHealthTab = 'broken' | 'orphans'

/** What the backlinks view shows, or null when no search has been made. */
export type ReferencesState =
  | { readonly phase: 'searching'; readonly target: string; readonly step?: FilesRead }
  | { readonly phase: 'done'; readonly target: string; readonly found: ReferencesFound }
  | { readonly phase: 'failed'; readonly target: string; readonly message: string }

/**
 * What the link-health view shows, or null when no scan has been run. `last` is the answer before
 * this check, of the same folders; it stays on screen until the new one is there. `step` comes once
 * the check takes longer than a moment.
 */
export type LinkHealthState =
  | {
      readonly phase: 'scanning'
      readonly last: WorkspaceLinkHealth | null
      readonly step?: FilesRead
    }
  | { readonly phase: 'done'; readonly health: WorkspaceLinkHealth }
  | { readonly phase: 'failed'; readonly message: string }

const FOLLOW_STORAGE_KEY = 'flitmark:references-follow'
export const LIVE_BACKLINKS_DEBOUNCE_MS = 400

function loadFollowPreference(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(FOLLOW_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function saveFollowPreference(value: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FOLLOW_STORAGE_KEY, value ? '1' : '0')
    }
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export const referencesMode = shallowRef<ReferencesMode>('backlinks')
export const linkHealthTab = shallowRef<LinkHealthTab>('broken')
export const healthWorkspaceFilter = ref<string>('all')
export const healthFolderFilter = ref<string>('')
export const healthSearchQuery = ref<string>('')
export const followActiveTab = ref<boolean>(loadFollowPreference())
export const referencesState = shallowRef<ReferencesState | null>(null)
export const linkHealthState = shallowRef<LinkHealthState | null>(null)

/** True while either Backlinks or Link Health holds content for the References sidebar panel. */
export const hasReferencesContent = computed(
  () => referencesState.value !== null || linkHealthState.value !== null,
)

/**
 * The number of the newest search and of the newest check. Rust stops an older one when it hears of
 * a higher number, and a reply that comes all the same is dropped here. They begin at the time, so
 * they are higher than any the page used before it was loaded again.
 */
let latestRefs = Date.now()
let latestHealth = Date.now()
let pendingExplicitBacklinks = false
/** True while the Backlinks list was dropped with the folders it came from and not searched again. */
let backlinksDropped = false

/** Whether two searches found the same, so a list on screen need not be drawn again. */
function isSameList(a: ReferencesFound, b: ReferencesFound): boolean {
  return (
    a.files === b.files &&
    a.scanned === b.scanned &&
    a.truncated === b.truncated &&
    a.references.length === b.references.length &&
    a.skipped.length === b.skipped.length &&
    a.references.every((one, at) => {
      const other = b.references[at]
      return (
        one.path === other?.path &&
        one.line === other.line &&
        one.column === other.column &&
        one.text === other.text
      )
    }) &&
    a.skipped.every((one, at) => {
      const other = b.skipped[at]
      return one.path === other?.path && one.reason === other.reason
    })
  )
}

/**
 * Lists every link to `path`, and shows the Backlinks view of the References panel.
 * When `silent` is true (live refresh on edits), keeps the previous results visible until the new
 * reply arrives so the list does not flicker.
 */
export async function findFileReferences(
  path: string,
  options: { readonly silent?: boolean; readonly reveal?: boolean } = {},
): Promise<void> {
  const mine = ++latestRefs
  backlinksDropped = false
  if (options.reveal !== false) {
    referencesMode.value = 'backlinks'
    pendingExplicitBacklinks = true
    showSidebar('references')
  }
  if (!options.silent || referencesState.value?.target !== path) {
    referencesState.value = { phase: 'searching', target: path }
  }
  try {
    const host = await getHost()
    if (mine !== latestRefs) return
    const found = await host.findReferences(path, dirtyBuffers(), mine, (step) => {
      // A list that stays on screen while it is searched again shows no progress.
      if (mine !== latestRefs || referencesState.value?.phase !== 'searching') return
      referencesState.value = { phase: 'searching', target: path, step }
    })
    if (mine !== latestRefs || found === null) return
    // Most edits to a note change no link to it, and a long list takes a while to draw.
    const shown = referencesState.value
    if (shown?.phase === 'done' && shown.target === path && isSameList(shown.found, found)) return
    referencesState.value = { phase: 'done', target: path, found }
  } catch (error) {
    if (mine === latestRefs) {
      // A tab stays open when its folder leaves the workspace, and Rust answers no more about it.
      const message =
        errorKind(error) === 'not-allowed'
          ? 'This file is not in a workspace folder.'
          : describe(error)
      referencesState.value = { phase: 'failed', target: path, message }
    }
  }
}

/** Scans all open workspace roots for broken links, broken `#anchors`, and orphan `.md` files. */
export async function checkWorkspaceLinks(): Promise<void> {
  const mine = ++latestHealth
  const before = linkHealthState.value
  const last =
    before?.phase === 'done' ? before.health : before?.phase === 'scanning' ? before.last : null
  referencesMode.value = 'health'
  linkHealthState.value = { phase: 'scanning', last }
  showSidebar('references')
  try {
    const host = await getHost()
    if (mine !== latestHealth) return
    const health = await host.checkWorkspaceLinks(dirtyBuffers(), mine, (step) => {
      if (mine !== latestHealth || linkHealthState.value?.phase !== 'scanning') return
      linkHealthState.value = { phase: 'scanning', last, step }
    })
    if (mine === latestHealth && health !== null) linkHealthState.value = { phase: 'done', health }
  } catch (error) {
    if (mine === latestHealth) {
      linkHealthState.value = { phase: 'failed', message: describe(error) }
    }
  }
}

/** Runs again what the view on screen lost when the workspace got other folders. */
function renewDropped(): void {
  if (referencesMode.value === 'health') {
    if (linkHealthState.value === null && workspaceRoots.value.length > 0) {
      void checkWorkspaceLinks()
    }
    return
  }
  if (!backlinksDropped) return
  const tab = activeTabId()
  const active = tab !== null && isActiveTabMarkdown() ? tabPath(tab) : null
  const path = referencesState.value?.target ?? active
  if (path !== null) void findFileReferences(path, { reveal: false })
}

/**
 * Both lists are about the folders that were open when they were made. When a folder is added or
 * removed they go, with any answer still on its way, and the view on screen is worked out again;
 * one that is not on screen waits until it is shown. The filter goes with the folder it names.
 */
watch(workspaceRoots, (roots, before) => {
  if (healthWorkspaceFilter.value !== 'all' && !roots.includes(healthWorkspaceFilter.value)) {
    healthWorkspaceFilter.value = 'all'
    healthFolderFilter.value = ''
  }
  latestHealth += 1
  linkHealthState.value = null
  const target = referencesState.value?.target
  if (target !== undefined) {
    latestRefs += 1
    // A note that went with its folder is not asked about again: the list is then of the active
    // tab. A file outside every folder stays, since the folders can still link to it.
    const isIn = (root: string): boolean => isUnderWorkspace(target, root)
    const gone = before.some(isIn) && !roots.some(isIn)
    referencesState.value = gone ? null : { phase: 'searching', target }
    backlinksDropped = true
  }
  if (sidebarVisible.value && sidebarPanel.value === 'references') renewDropped()
})

/** Switches between Backlinks and Link Health inside the References panel. */
export function setReferencesMode(mode: ReferencesMode): void {
  referencesMode.value = mode
  if (mode === 'health') {
    if (linkHealthState.value === null) void checkWorkspaceLinks()
    return
  }
  renewDropped()
  if (followActiveTab.value || referencesState.value === null) {
    const tab = activeTabId()
    const path = tab === null ? null : tabPath(tab)
    if (path !== null) void findFileReferences(path, { reveal: false })
  }
}

/** Toggles live Follow active tab mode, persisting the preference and refreshing immediately. */
export function setFollowActiveTab(next: boolean): void {
  followActiveTab.value = next
  saveFollowPreference(next)
  if (next && referencesMode.value === 'backlinks') {
    const tab = activeTabId()
    const path = tab === null ? null : tabPath(tab)
    if (path !== null) void findFileReferences(path, { reveal: false })
  }
}

export function toggleFollowActiveTab(): void {
  setFollowActiveTab(!followActiveTab.value)
}

/** True when the active tab is a saved Markdown document. */
function isActiveTabMarkdown(): boolean {
  const tab = activeTabId()
  return tab !== null && tabRecord(tab)?.kind === 'markdown' && tabPath(tab) !== null
}

/**
 * Watches active tab switches and debounced document edits while Follow active tab is on and the
 * Backlinks view is shown. Also auto-switches to Link Health when entering References while the
 * active tab is not a Markdown document (issue #92). Returns the cleanup function.
 */
export function watchLiveBacklinks(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined

  const activeFilePath = (): string | null => {
    const tab = activeTabId()
    return tab === null ? null : tabPath(tab)
  }

  const refresh = (silent: boolean): void => {
    if (
      !followActiveTab.value ||
      sidebarPanel.value !== 'references' ||
      referencesMode.value !== 'backlinks'
    ) {
      return
    }
    const path = activeFilePath()
    if (path === null) return
    void findFileReferences(path, { silent, reveal: false })
  }

  const schedule = (): void => {
    if (
      !followActiveTab.value ||
      sidebarPanel.value !== 'references' ||
      referencesMode.value !== 'backlinks'
    ) {
      return
    }
    clearTimeout(timer)
    timer = setTimeout(() => {
      refresh(true)
    }, LIVE_BACKLINKS_DEBOUNCE_MS)
  }

  // When switching to the References panel on a non-Markdown (or empty) tab, auto-switch to Link
  // Health so the user sees actionable workspace link status right away.
  const stopPanel = watch(
    () => sidebarPanel.value,
    (panel, prev) => {
      if (panel !== 'references') return
      const explicit = pendingExplicitBacklinks
      pendingExplicitBacklinks = false
      renewDropped()
      if (!isActiveTabMarkdown()) {
        const shouldAutoHealth = prev === undefined ? referencesState.value === null : !explicit
        if (shouldAutoHealth) {
          if (referencesMode.value !== 'health') setReferencesMode('health')
          else if (linkHealthState.value === null) void checkWorkspaceLinks()
        }
        return
      }
      if (referencesMode.value === 'backlinks' && referencesState.value === null) {
        const path = activeFilePath()
        if (path !== null) void findFileReferences(path, { reveal: false })
      }
    },
    { immediate: true },
  )

  const stopTab = watch(
    () =>
      [activeFilePath(), followActiveTab.value, sidebarPanel.value, referencesMode.value] as const,
    ([path, follow, panel, mode], prev) => {
      clearTimeout(timer)
      if (!follow || panel !== 'references' || mode !== 'backlinks' || path === null) return
      const sameTarget = prev?.[0] === path
      if (sameTarget && referencesState.value?.target === path) return
      void findFileReferences(path, { silent: sameTarget, reveal: false })
    },
    { immediate: true },
  )

  const stopDocs = watchDocuments(schedule)

  return () => {
    clearTimeout(timer)
    stopPanel()
    stopTab()
    stopDocs()
  }
}

/** Forgets the list and goes back to the folders. */
export function closeReferences(): void {
  latestRefs += 1
  latestHealth += 1
  referencesState.value = null
  linkHealthState.value = null
  showSidebar('folders')
}

/** Opens the file a reference is in and puts the caret on its link. */
export async function openReference(reference: Reference): Promise<void> {
  await openLocation(reference.path, reference.line, reference.column)
}

/** Opens the file holding a broken workspace link and places the caret on its line/column. */
export async function openBrokenLink(link: BrokenWorkspaceLink): Promise<void> {
  await openLocation(link.path, link.line, link.column)
}

/** Opens an orphan Markdown file in a tab. */
export async function openOrphanFile(path: string): Promise<void> {
  try {
    await openPath(path)
  } catch (error) {
    reportError(`Could not open ${path}: ${describe(error)}`)
  }
}

async function openLocation(path: string, lineNumber: number, column: number): Promise<void> {
  try {
    const tab = await openPath(path)
    const follower = followerOfTab(tab)
    if (follower === undefined) return
    const doc = follower.state.doc
    const line = doc.line(Math.min(Math.max(lineNumber, 1), doc.lines))
    follower.reveal(line.from + Math.min(column, line.length))
  } catch (error) {
    reportError(`Could not open ${path}: ${describe(error)}`)
  }
}

/** Puts the module back as it starts. For tests. */
export function resetReferences(): void {
  latestRefs += 1
  latestHealth += 1
  pendingExplicitBacklinks = false
  backlinksDropped = false
  referencesMode.value = 'backlinks'
  linkHealthTab.value = 'broken'
  healthWorkspaceFilter.value = 'all'
  healthFolderFilter.value = ''
  healthSearchQuery.value = ''
  followActiveTab.value = false
  saveFollowPreference(false)
  referencesState.value = null
  linkHealthState.value = null
}
