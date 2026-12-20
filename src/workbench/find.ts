import { ref } from 'vue'
import { followerOfTab } from '@/documents/store'
import {
  EMPTY_FIND,
  findEffect,
  findNext,
  findPrevious,
  replaceEvery,
  replaceOne,
  seedFromSelection,
  type FindSpec,
} from '@/editor/find'
import { focusActiveEditor } from './focus'
import { findPane } from './splitTree'
import { tabRecord, tabView, workbenchLayout } from './store'
import { docIdOf } from './tabs'

/**
 * Find and replace for the workbench (P7-T1, refined P9.3-T80). There is one Find bar rendered
 * below all split panes (Sublime Text style), targeting the active pane's tab. Search highlights
 * and the status bar match count apply to the active pane only; switching panes moves the
 * highlights to the newly active tab and clears the previous one.
 */

/** What the single workbench Find bar is showing. */
export interface FindBarState {
  /** The replace row is open. */
  readonly replace: boolean
  /** Counts the requests to move focus into the bar's search box; 0 means none was made. */
  readonly focus: number
}

/** The query, what to replace it with and the switches. */
export const findSpec = ref<FindSpec>({ ...EMPTY_FIND })

/** The single workbench Find bar state, or null when closed. */
export const findBar = ref<FindBarState | null>(null)

/**
 * What the Find bar says about matches in the active pane ("3 of 12", "No results"). The bar
 * writes it as the active editor reports a count and clears it when closed; the status bar shows it.
 */
export const findCount = ref<string>('')

export interface FindTarget {
  readonly paneId: string
  readonly tabId: string
  readonly docId: number
}

/**
 * The active pane and its tab when that tab shows a document the bar can search.
 * Pure: holds no editor/Follower instance so callers can use it inside Vue `computed()`.
 */
export function activeFindTarget(): FindTarget | null {
  const layout = workbenchLayout.value
  const tabId = findPane(layout, layout.activePane)?.activeTab ?? null
  if (tabId === null) return null
  const docId = docIdOf(tabRecord(tabId)) ?? null
  return docId === null ? null : { paneId: layout.activePane, tabId, docId }
}

/** True when the active tab is a file Find can search. */
export function canFind(): boolean {
  return activeFindTarget() !== null
}

/**
 * `query` as folder search should start it: the selected line of the active editor when there is
 * one (the rule Find uses), else `query` as it was. `regexp` says whether a pattern is typed, so
 * a selection with symbols in it is escaped to match as written.
 */
export function seedQueryFromEditor(query: string, regexp: boolean): string {
  const t = activeFindTarget()
  const follower = t === null ? undefined : followerOfTab(t.tabId)
  if (follower === undefined) return query
  return seedFromSelection(follower.state, { ...EMPTY_FIND, search: query, regexp }).search
}

/** Changes part of the query. */
export function setFind(patch: Partial<FindSpec>): void {
  findSpec.value = { ...findSpec.value, ...patch }
}

/**
 * Opens the single Find bar and puts the caret in its search box, with the selected piece of one
 * line as the query when there is one. `replace` also opens the replace row. `takeFocus` false
 * opens it without moving focus, for F3, which steps through matches while you keep writing.
 */
export function openFind(replace = false, takeFocus = true): void {
  const t = activeFindTarget()
  const follower = t === null ? undefined : followerOfTab(t.tabId)
  if (t === null || follower === undefined) return
  findSpec.value = seedFromSelection(follower.state, findSpec.value)
  const open = findBar.value
  findBar.value = {
    // A tab in reading view is searched, never replaced in.
    replace: tabView(t.tabId) !== 'reading' && (replace || (open?.replace ?? false)),
    focus: (open?.focus ?? 0) + (takeFocus ? 1 : 0),
  }
}

/** Shows or hides the replace row of the Find bar. */
export function toggleReplaceRow(): void {
  const open = findBar.value
  if (open !== null) findBar.value = { ...open, replace: !open.replace }
}

/**
 * Closes the Find bar. With `returnFocus` the caret goes back to the editor, which is what Escape
 * and the close button want: the user was searching in order to write.
 */
export function closeFind(returnFocus = true): void {
  findBar.value = null
  findCount.value = ''
  if (returnFocus) focusActiveEditor()
}

/** Puts the query on a tab's state, or an empty one to take its marks away. */
export function applyFind(tabId: string, spec: FindSpec): void {
  followerOfTab(tabId)?.reconfigure(findEffect(spec))
}

/** What the bar and the commands can do to the current match. */
export type FindAction = 'next' | 'previous' | 'replace' | 'replaceAll'

const RUN = {
  next: findNext,
  previous: findPrevious,
  replace: replaceOne,
  replaceAll: replaceEvery,
} as const

/**
 * Runs one of the actions on a tab's view, with the query as it is now. False when there is no
 * match, no view, or (for a replace) the document is read-only.
 */
export function runFind(tabId: string, action: FindAction): boolean {
  const follower = followerOfTab(tabId)
  const view = follower?.view ?? null
  if (follower === undefined || view === null) return false
  // The bar sets the query as it changes; setting it again here covers a key pressed with no bar.
  follower.reconfigure(findEffect(findSpec.value))
  return RUN[action](view)
}

/**
 * Find Next and Find Previous from the keyboard. With no bar open they open one first, so the
 * marks and the count are on screen for the match they select.
 */
export function stepFind(direction: 'next' | 'previous'): void {
  const t = activeFindTarget()
  if (t === null) return
  if (findBar.value === null) openFind(false, false)
  runFind(t.tabId, direction)
}

/** Puts the module back as it starts. For tests. */
export function resetFind(): void {
  findSpec.value = { ...EMPTY_FIND }
  findBar.value = null
  findCount.value = ''
}
