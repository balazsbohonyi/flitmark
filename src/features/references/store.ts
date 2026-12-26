import { computed, ref, shallowRef, watch } from 'vue'
import { describe, followerOfTab, openPath, watchDocuments } from '@/documents/store'
import { dirtyBuffers } from '@/features/links/rewrite'
import {
  getHost,
  type BrokenWorkspaceLink,
  type Reference,
  type ReferencesFound,
  type WorkspaceLinkHealth,
} from '@/platform'
import { reportError } from '@/shell/toasts'
import { showSidebar, sidebarPanel } from '@/workbench/sidebar'
import { activeTabId, tabPath } from '@/workbench/tabMenu'

/**
 * Find File References & Workspace Link Health: lists incoming links to one file (optionally
 * following the active tab live) and scans the open workspace for broken file links, broken
 * `#anchor` links, and orphan `.md` files inside the same sidebar panel (issue #79).
 */

export type ReferencesMode = 'backlinks' | 'health'

/** What the backlinks view shows, or null when no search has been made. */
export type ReferencesState =
  | { readonly phase: 'searching'; readonly target: string }
  | { readonly phase: 'done'; readonly target: string; readonly found: ReferencesFound }
  | { readonly phase: 'failed'; readonly target: string; readonly message: string }

/** What the link-health view shows, or null when no scan has been run. */
export type LinkHealthState =
  | { readonly phase: 'scanning' }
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
export const followActiveTab = ref<boolean>(loadFollowPreference())
export const referencesState = shallowRef<ReferencesState | null>(null)
export const linkHealthState = shallowRef<LinkHealthState | null>(null)

/** True while either Backlinks or Link Health holds content for the References sidebar panel. */
export const hasReferencesContent = computed(
  () => referencesState.value !== null || linkHealthState.value !== null,
)

/** Sequence counters drop stale in-flight replies when a newer request supersedes them. */
let latestRefs = 0
let latestHealth = 0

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
  if (options.reveal !== false) {
    referencesMode.value = 'backlinks'
    showSidebar('references')
  }
  if (!options.silent || referencesState.value?.target !== path) {
    referencesState.value = { phase: 'searching', target: path }
  }
  try {
    const host = await getHost()
    const found = await host.findReferences(path, dirtyBuffers())
    if (mine === latestRefs) referencesState.value = { phase: 'done', target: path, found }
  } catch (error) {
    if (mine === latestRefs) {
      referencesState.value = { phase: 'failed', target: path, message: describe(error) }
    }
  }
}

/** Scans all open workspace roots for broken links, broken `#anchors`, and orphan `.md` files. */
export async function checkWorkspaceLinks(): Promise<void> {
  const mine = ++latestHealth
  referencesMode.value = 'health'
  linkHealthState.value = { phase: 'scanning' }
  showSidebar('references')
  try {
    const host = await getHost()
    const health = await host.checkWorkspaceLinks(dirtyBuffers())
    if (mine === latestHealth) linkHealthState.value = { phase: 'done', health }
  } catch (error) {
    if (mine === latestHealth) {
      linkHealthState.value = { phase: 'failed', message: describe(error) }
    }
  }
}

/** Switches between Backlinks and Link Health inside the References panel. */
export function setReferencesMode(mode: ReferencesMode): void {
  referencesMode.value = mode
  if (mode === 'health') {
    if (linkHealthState.value === null) void checkWorkspaceLinks()
    return
  }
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

/**
 * Watches active tab switches and debounced document edits while Follow active tab is on and the
 * Backlinks view is shown. Returns the cleanup function.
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
  referencesMode.value = 'backlinks'
  followActiveTab.value = false
  saveFollowPreference(false)
  referencesState.value = null
  linkHealthState.value = null
}
