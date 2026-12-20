import type { ChangeDesc } from '@codemirror/state'
import { watch } from 'vue'
import { paletteMode } from '@/features/palette/state'
import { selectTab, tabRecord, tabsOfDocument, workbenchLayout } from '@/workbench/store'
import { findPane, type TabId } from '@/workbench/splitTree'
import {
  documentById,
  documentOfTab,
  followerOfTab,
  onDocumentEdited,
  openPath,
  watchDocuments,
} from './store'

/**
 * Where the user has been, for Go Back and Go Forward. One observer sees every move: the active tab
 * changing, and the caret of the active tab moving. Nothing that jumps has to say so, which is why
 * no other module imports a recording function (D81).
 */
export interface Location {
  readonly tabId: TabId
  /** Null for a tab with no document, such as Settings or an image: it has a place but no caret. */
  readonly docId: number | null
  /** The document's path, in case the tab has closed since. */
  readonly path: string
  readonly pos: number
}

/** Older first. `index` is the entry the user is at now. */
let entries: Location[] = []
let index = -1

/** The most a session remembers; older entries go first. */
const LIMIT = 100

/** How many lines a caret has to move for the place it left to be worth going back to. */
export const FAR_LINES = 10

/** Moves closer together than this are one journey, whose stops on the way are not kept. */
export const JOURNEY_MS = 500

/** What the observer saw last: the place itself, its text and how often its tab was jumped in. */
let here: Location | null = null
let seenText: unknown = null
let seenJumps = 0
let movedAt = Number.NEGATIVE_INFINITY

/** How the journey under way made the newest entry, or null when it has made none. */
let madeBy: 'tab' | 'jump' | 'caret' | null = null

/** True while going back or forward moves things itself. */
let walking = false

/** The place in the active tab of the active pane. Never makes a follower, so it costs no parse. */
function activeLocation(): Location | null {
  const layout = workbenchLayout.value
  const tabId = findPane(layout, layout.activePane)?.activeTab ?? null
  if (tabId === null) return null
  const doc = documentOfTab(tabId)
  if (doc === undefined) return { tabId, docId: null, path: '', pos: 0 }
  return { tabId, docId: doc.id, path: doc.path, pos: doc.caretOf(tabId).head }
}

/** True when the two places are in different tabs, or `FAR_LINES` apart in one. */
function far(a: Location, b: Location): boolean {
  if (a.tabId !== b.tabId) return true
  const text = documentOfTab(b.tabId)?.master.doc
  if (text === undefined) return false
  const lineOf = (pos: number): number => text.lineAt(Math.min(pos, text.length)).number
  return Math.abs(lineOf(a.pos) - lineOf(b.pos)) >= FAR_LINES
}

/** Keeps where the caret was last in the entry the user is at, so a return lands there. */
function settle(): void {
  if (here !== null && entries[index]?.tabId === here.tabId) entries[index] = here
}

function push(location: Location): void {
  // Anything ahead (places reached by going back) is dropped, as in a browser.
  entries = [...entries.slice(0, index + 1), location].slice(-LIMIT)
  index = entries.length - 1
}

/** Takes the place as it is now as the one seen, without recording a move. */
function look(location: Location | null): void {
  here = location
  const doc = location === null ? undefined : documentOfTab(location.tabId)
  seenText = doc?.master.doc ?? null
  seenJumps = location === null ? 0 : (doc?.jumpsOf(location.tabId) ?? 0)
}

/** Looks at where the user is now and records it when it is a move. Runs on every key. */
function observe(): void {
  // Go to Line moves the caret as the number is typed, and back when it is called off.
  if (walking || paletteMode.value === 'line') return
  const now = activeLocation()
  // An empty pane is no place; the one before it stays the last.
  if (now === null) return
  const before = here
  if (before === null || index < 0) {
    push(now)
    look(now)
    return
  }
  const doc = documentOfTab(now.tabId)
  const switched = before.tabId !== now.tabId
  const jumped = !switched && (doc?.jumpsOf(now.tabId) ?? 0) !== seenJumps
  if (!switched && (doc?.master.doc ?? null) !== seenText) {
    // An edit takes the caret along. It is no move, however far it goes.
    look(now)
    settle()
    madeBy = null
    return
  }
  if (!switched && before.pos === now.pos) {
    look(now)
    return
  }

  const time = performance.now()
  if (time - movedAt >= JOURNEY_MS) madeBy = null
  // A journey of plain caret moves is left from where it began; anything else from where it stood.
  if (switched || jumped || time - movedAt >= JOURNEY_MS) settle()
  movedAt = time

  const newest = entries[index]
  const previous = entries[index - 1]
  // A tab switch leaves a place behind even in a journey, unless the journey only passed through.
  const replaces = switched ? madeBy === 'tab' : madeBy !== null
  if (replaces) {
    if (previous !== undefined && !jumped && madeBy !== 'jump' && !far(previous, now)) {
      // The journey came back to where it began.
      entries.splice(index, 1)
      index -= 1
      madeBy = null
    } else {
      entries[index] = now
      if (jumped) madeBy = 'jump'
    }
  } else if (jumped || newest === undefined || far(newest, now)) {
    push(now)
    madeBy = switched ? 'tab' : jumped ? 'jump' : 'caret'
  }
  look(now)
}

/** Keeps every place in an open document on its text when the text before it changes. */
function follow(docId: number, changes: ChangeDesc): void {
  const moved = (entry: Location): Location =>
    entry.docId === docId
      ? { ...entry, pos: changes.mapPos(Math.min(entry.pos, changes.length), 1) }
      : entry
  entries = entries.map(moved)
  if (here !== null) here = moved(here)
}

/** True when a location can still be shown: its tab is open, or its document or file can be. */
function reachable(location: Location): boolean {
  if (tabRecord(location.tabId) !== undefined) return true
  if (location.docId === null) return false
  return location.path !== '' || documentById(location.docId) !== undefined
}

/**
 * The nearest entry in a direction that a press can go to, or -1. It passes over places that are
 * gone, and over the very place the user is at, which closing a tab can leave next to itself.
 */
function nextStop(direction: -1 | 1): number {
  for (let at = index + direction; at >= 0 && at < entries.length; at += direction) {
    const entry = entries[at]
    if (entry === undefined || !reachable(entry)) continue
    if (entry.tabId !== here?.tabId || entry.pos !== here.pos) return at
  }
  return -1
}

/** Puts the caret back at a location: its tab if it is still open, its file otherwise. */
async function visit(location: Location): Promise<boolean> {
  if (tabRecord(location.tabId) !== undefined) {
    selectTab(location.tabId)
    if (location.docId !== null) followerOfTab(location.tabId)?.returnTo(location.pos)
    return true
  }
  if (location.docId === null) return false
  // The tab closed. Another tab on its document does, or its file in a new tab, if it still opens.
  const open = documentById(location.docId)
  const other = tabsOfDocument(location.docId)[0]
  try {
    const tabId = other ?? (await openPath(open?.path ?? location.path))
    if (other !== undefined) selectTab(other)
    const docId = documentOfTab(tabId)?.id ?? null
    // Every other place in the closed tab is in this one now.
    entries = entries.map((entry) =>
      entry.tabId === location.tabId ? { ...entry, tabId, docId } : entry,
    )
    followerOfTab(tabId)?.returnTo(location.pos)
    return true
  } catch {
    return false
  }
}

/** Moves one step through the history: -1 is back, +1 is forward. False when there is none. */
async function step(direction: -1 | 1): Promise<boolean> {
  if (walking) return false
  observe()
  settle()
  walking = true
  try {
    for (;;) {
      const target = nextStop(direction)
      const location = entries[target]
      if (location === undefined) return false
      if (await visit(location)) {
        index = target
        return true
      }
      // A file that is gone is dropped, and the same press goes on past it.
      entries.splice(target, 1)
      if (direction === -1) index -= 1
    }
  } finally {
    walking = false
    madeBy = null
    movedAt = Number.NEGATIVE_INFINITY
    look(activeLocation())
  }
}

/** Go Back: back to the previous location. */
export function goBack(): Promise<boolean> {
  return step(-1)
}

/** Go Forward: forward again after going back. */
export function goForward(): Promise<boolean> {
  return step(1)
}

export function canGoBack(): boolean {
  return nextStop(-1) !== -1
}

export function canGoForward(): boolean {
  return nextStop(1) !== -1
}

/** Starts over from where the user is now: after the session is restored, and in tests. */
export function resetHistory(): void {
  entries = []
  index = -1
  here = null
  madeBy = null
  movedAt = Number.NEGATIVE_INFINITY
  watchDocuments(observe)
  observe()
}

/** For tests: the entries and the current index. */
export function historySnapshot(): { entries: readonly Location[]; index: number } {
  return { entries: [...entries], index }
}

watchDocuments(observe)
onDocumentEdited(follow)
// At once, so each stop of a quick run of changes is seen in its order.
watch(workbenchLayout, observe, { flush: 'sync' })
// Once the box has closed and, when it was called off, the caret is back.
watch(paletteMode, observe, { flush: 'post' })
