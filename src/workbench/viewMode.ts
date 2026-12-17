import { documentOfTab } from '@/documents/store'
import {
  beforeReadingOf,
  isTabParsing,
  isTabRendered,
  rememberBeforeReading,
  setTabRendered,
  setTabView,
  tabView,
} from './store'
import type { TabView } from './tabs'

/**
 * The view of a Markdown tab: live preview, raw source, or (from T29) reading. A view belongs to
 * the tab, not to its pane: another tab in the same pane, or one that shows the same document in
 * another pane, keeps its own, and a tab keeps its view when it moves. It lives on the tab's
 * record, so the session can write it (P9.2-T33).
 */
export type { TabView }

/** True while the tab shows its raw Markdown. Reads reactive state. */
export function isRawTab(tabId: string): boolean {
  return tabView(tabId) === 'source'
}

/**
 * The view Toggle Raw Markdown gives a tab: source from live and from reading, live from source.
 * Reading is reached only by its own button, never by this toggle.
 */
export function afterSourceToggle(view: TabView): TabView {
  return view === 'source' ? 'live' : 'source'
}

/** Switches one tab between raw Markdown and live preview. Returns the new view. */
export function toggleRaw(tabId: string): TabView {
  const next = afterSourceToggle(tabView(tabId))
  setTabView(tabId, next)
  return next
}

/**
 * Switches a tab to a view. Reading draws the page, so a tab of a file above the size limit is
 * asked to be rendered first, which parses its whole text behind the progress bar.
 */
export function showTabView(tabId: string, view: TabView): void {
  if (view === 'reading' && documentOfTab(tabId)?.renderable === true && !isTabRendered(tabId)) {
    setTabRendered(tabId, true)
  }
  setTabView(tabId, view)
}

/** True for a tab of a file above the size limit, which is drawn plain until it is asked to render. */
function isLargeTab(tabId: string): boolean {
  return documentOfTab(tabId)?.renderable === true
}

/**
 * The view the switcher shows a tab in. An unrendered tab above the size limit is in the view
 * `live` until rendered, so it counts as `source` here (ISC-1337). Once rendered, or for any
 * other tab, the switcher shows `tabView`.
 */
export function switcherView(tabId: string): TabView {
  const view = tabView(tabId)
  return view === 'live' && isLargeTab(tabId) && !isTabRendered(tabId) ? 'source' : view
}

/**
 * Puts a tab in a view the way the switcher names it, with nothing remembered for Toggle Reading
 * View. On an unrendered tab above the size limit, `source` stays unrendered plain text, while
 * `live` and `reading` render the whole text behind the progress bar. Once rendered, the parser is
 * kept across all three views (ISC-1337, ISC-1420).
 */
export function applyView(tabId: string, view: TabView): void {
  if (isLargeTab(tabId) && !isTabRendered(tabId)) {
    if (view === 'source') {
      setTabRendered(tabId, false)
      setTabView(tabId, 'live')
      return
    }
    setTabRendered(tabId, true)
  }
  setTabView(tabId, view)
}

/**
 * A click on an icon of the switcher. The tab's current view does nothing. Reading goes through
 * Toggle Reading View, so the tab remembers the view to go back to; live and source are set
 * directly, from any view.
 */
export function pickView(tabId: string, view: TabView): void {
  if (switcherView(tabId) === view) return
  if (view === 'reading') toggleReading(tabId)
  else applyView(tabId, view)
}

/**
 * What Toggle Raw Markdown does to a tab above the size limit: if unrendered, it renders into live
 * preview; if mid-parse, it cancels the render back to plain source (ISC-878); once rendered, it
 * keeps the parser and toggles between live preview and parsed source (or from reading to parsed
 * source, ISC-1420).
 */
export function toggleRenderedTab(tabId: string): void {
  if (!isTabRendered(tabId)) {
    setTabRendered(tabId, true)
    setTabView(tabId, 'live')
    return
  }
  if (isTabParsing(tabId)) {
    setTabRendered(tabId, false)
    setTabView(tabId, 'live')
    return
  }
  setTabView(tabId, afterSourceToggle(tabView(tabId)))
}

/**
 * The reading icon and Toggle Reading View: from reading back to what the tab showed before, from
 * either editing view to reading. A tab above the size limit that was plain source goes back to it,
 * as Toggle Raw Markdown does from reading. Only the tab's own view changes. Returns the new view.
 */
export function toggleReading(tabId: string): TabView {
  const view = tabView(tabId)
  if (view === 'reading') {
    const before = beforeReadingOf(tabId)
    if (before.plain) setTabRendered(tabId, false)
    setTabView(tabId, before.view)
    return before.view
  }
  const renderable = documentOfTab(tabId)?.renderable === true
  rememberBeforeReading(tabId, { view, plain: renderable && !isTabRendered(tabId) })
  showTabView(tabId, 'reading')
  return 'reading'
}

/** The three views the switcher names, in the order of its icons: source is always the first. */
export const SWITCHER_VIEWS: readonly TabView[] = ['source', 'live', 'reading']

/** What the switcher calls each view. */
export const VIEW_NAMES: Readonly<Record<TabView, string>> = {
  live: 'Live preview',
  reading: 'Reading view',
  source: 'Source',
}

/** The two commands that change a tab's view with one key: Toggle Reading View and Toggle Raw Source. */
export type ViewKey = 'reading' | 'raw'

/**
 * The key that puts a tab in `target` with one press, from where it is now, or null when none does
 * (ISC-1342). `current` is the switcher's view of the tab and `before` what it showed before reading.
 * Reading is one press of its key from live and source; source is one press of the raw key from live
 * and reading; live is one press of the raw key from source, and from reading one press of the
 * reading key only when reading came from rendered live. A tab's own view has no key.
 */
export function viewKeyFor(
  current: TabView,
  before: { readonly view: TabView; readonly plain: boolean },
  target: TabView,
): ViewKey | null {
  if (target === current) return null
  if (target === 'reading') return 'reading'
  if (target === 'source') return 'raw'
  if (current === 'source') return 'raw'
  return before.view === 'live' && !before.plain ? 'reading' : null
}

/**
 * The hint of one icon of the switcher: its name, or `Current view: <name>`; the key that reaches it
 * (`key` is that key as the bindings show it, left out when none does); and what a Ctrl+click on it
 * does, which is nothing for the view the tab is in when it has no partner (ISC-1342).
 */
export function viewIconHint(
  view: TabView,
  current: boolean,
  key: string | undefined,
  linked: boolean,
): string {
  const name = VIEW_NAMES[view]
  const lines = [current ? `Current view: ${name}` : name]
  if (key !== undefined) lines.push(`Press ${key}`)
  if (linked)
    lines.push(
      current ? 'Ctrl+click to show the linked tab' : 'Ctrl+click to show it in the linked tab',
    )
  else if (!current) lines.push('Ctrl+click to open to the right')
  return lines.join('\n')
}
