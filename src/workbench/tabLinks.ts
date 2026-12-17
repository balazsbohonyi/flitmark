import { reactive, ref, watch } from 'vue'
import { openTabToTheRight, selectTab, tabRecord, workbenchLayout } from './store'
import { focusActiveEditor } from './focus'
import { paneOfTab, type TabId } from './splitTree'
import type { TabView } from './tabs'
import { applyView, pickView, switcherView } from './viewMode'

/**
 * Two tabs of one document linked, to scroll together (P9.2-T31, T32). A link is only a pair of tab
 * ids: it never reads or writes a view, so the two may show the same view and stay linked, and a
 * click on the view switcher and Toggle Raw Markdown act on one tab and never on its partner. Only
 * Ctrl+click on an icon puts the partner in a view (`openOtherView`). A tab has at most
 * one partner. The pair is not saved by the layout; the session writes it (P9.2-T33).
 */
const partners = reactive(new Map<TabId, TabId>())

/** Counts every link made and ended, for the session journal. */
export const linksVersion = ref(0)

/** The tab linked to this one, if any. Reads reactive state. */
export function partnerOf(tabId: TabId): TabId | undefined {
  return partners.get(tabId)
}

/** True while the tab is linked to another. */
export function isLinked(tabId: TabId): boolean {
  return partners.has(tabId)
}

/** Every link, each pair once. */
export function linkedPairs(): [TabId, TabId][] {
  return [...partners].filter(([a, b]) => a < b)
}

/** The two lines of the link icon's hint, as the tab strip shows them. */
export const LINK_HINT = ['Linked: scrolls together with its partner', 'Click to unlink'].join('\n')

/** Unlinks a tab and its partner. Both stay open and keep their views. */
export function unlinkTab(tabId: TabId): void {
  const partner = partners.get(tabId)
  if (partner === undefined) return
  partners.delete(tabId)
  partners.delete(partner)
  linksVersion.value++
}

/** Ends every link, as a restored workbench starts over. */
export function clearLinks(): void {
  if (partners.size === 0) return
  partners.clear()
  linksVersion.value++
}

/** Links two tabs, each leaving the partner it had. */
export function linkTabs(a: TabId, b: TabId): void {
  if (a === b) return
  unlinkTab(a)
  unlinkTab(b)
  partners.set(a, b)
  partners.set(b, a)
  linksVersion.value++
}

/**
 * A link ends with either tab, and with the two sharing a pane, which shows one of them. Moving a
 * tab anywhere else keeps it. Runs on every change of the layout, so a closed tab, a move, a drop
 * on an edge and a reset all reach the same rule.
 */
watch(
  workbenchLayout,
  (layout) => {
    for (const [a, b] of linkedPairs()) {
      const first = paneOfTab(layout, a)
      const second = paneOfTab(layout, b)
      if (first === undefined || second === undefined || first.id === second.id) unlinkTab(a)
    }
  },
  { flush: 'sync' },
)

/**
 * The other action of the view switcher: Ctrl+click on an icon. A tab with a partner shows the
 * partner, in the clicked view when neither the tab nor the partner is in it already, so a link
 * stays one to one (ISC-1335). A tab without one opens its document in a new pane to the right in
 * the clicked view and links the two; the first tab stays as it was. The tab's own current view
 * opens nothing (ISC-1336). Returns the tab that is shown.
 */
export function openOtherView(tabId: TabId, view: TabView): TabId | undefined {
  const current = switcherView(tabId)
  const partner = partners.get(tabId)
  if (partner !== undefined) {
    if (view !== current && view !== switcherView(partner)) pickView(partner, view)
    selectTab(partner)
    focusActiveEditor()
    return partner
  }
  const record = tabRecord(tabId)
  if (record?.kind !== 'markdown' || view === current) return undefined
  // Opened unrendered in live, then put in its view with nothing remembered for Toggle Reading View,
  // so a file above the size limit comes out rendered or plain as the view says, whatever the first
  // tab is, and is not left as read-only plain source in a view that draws a page.
  const opened = openTabToTheRight(tabId, { kind: record.kind, docId: record.docId })
  applyView(opened, view)
  linkTabs(tabId, opened)
  focusActiveEditor()
  return opened
}
