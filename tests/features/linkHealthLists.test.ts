// @vitest-environment jsdom
import { nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SLOW_HINT_DELAY } from '@/components/hintDelay'
import { resetDocuments } from '@/documents/store'
import ReferencesPanel from '@/features/references/ReferencesPanel.vue'
import { rowsInView, rowTops } from '@/features/references/rowWindow'
import {
  checkWorkspaceLinks,
  healthSearchQuery,
  linkHealthTab,
  referencesMode,
  resetReferences,
} from '@/features/references/store'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { setHost, type BrokenWorkspaceLink } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { resetSidebar } from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'

const ORPHANS = 10_000
const BROKEN = 2000
const LINKS_PER_FILE = 5

const pad = (n: number): string => String(n).padStart(5, '0')

describe('ISC-1835: which rows of a list with several row heights are drawn', () => {
  // Fifty files, each a 30 px row and four rows of 46 px after it.
  const heights = Array.from({ length: 250 }, (_, n) => (n % 5 === 0 ? 30 : 46))
  const tops = rowTops(heights)
  const end = tops[heights.length] ?? 0

  it('holds every row that shows, at any scroll position', () => {
    for (let top = 0; top <= end - 400; top += 7) {
      const { start, end: stop } = rowsInView(tops, top, 400)
      const visible = heights.flatMap((height, n) => {
        const at = tops[n] ?? 0
        return at < top + 400 && at + height > top ? [n] : []
      })
      expect(start).toBeLessThanOrEqual(visible[0] ?? -1)
      expect(stop).toBeGreaterThan(visible.at(-1) ?? Infinity)
      expect(stop - start).toBeLessThan(40)
    }
  })

  it('takes a position past the end as the end, and has nothing for an empty list', () => {
    expect(rowsInView(tops, 1_000_000, 400)).toEqual(rowsInView(tops, end - 400, 400))
    expect(rowsInView(tops, 1_000_000, 400).end).toBe(250)
    expect(rowsInView(tops, -50, 400).start).toBe(0)
    expect(rowsInView(rowTops([]), 300, 400)).toEqual({ start: 0, end: 0 })
    expect(rowsInView(rowTops([30, 46]), 0, 400)).toEqual({ start: 0, end: 2 })
  })
})

describe('ISC-1835 to ISC-1837: Broken Links and Orphan Files with thousands of rows', () => {
  let host: MockHost
  let root: HTMLElement
  let app: App
  let orphans: string[]
  let broken: BrokenWorkspaceLink[]

  const all = (selector: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)]
  const text = (element: Element | undefined | null): string =>
    element?.textContent.replace(/\s+/g, ' ').trim() ?? ''
  const scroller = (): HTMLElement => {
    const element = root.querySelector('[data-row]')?.parentElement?.parentElement
    if (!element) throw new Error('no list')
    return element
  }
  const scrollTo = async (top: number): Promise<void> => {
    scroller().scrollTop = top
    scroller().dispatchEvent(new Event('scroll'))
    await nextTick()
  }

  beforeEach(async () => {
    resetWorkbench()
    resetDocuments()
    resetSidebar()
    resetReferences()
    resetTree()
    orphans = Array.from({ length: ORPHANS }, (_, n) => `C:/ws/notes/orphan-${pad(n)}.md`)
    broken = Array.from({ length: BROKEN }, (_, n) => ({
      path: `C:/ws/docs/file-${pad(Math.floor(n / LINKS_PER_FILE))}.md`,
      line: (n % LINKS_PER_FILE) + 3,
      column: 0,
      target: `gone-${pad(n)}.md`,
      kind: 'missing-file' as const,
      reason: 'Missing file',
    }))
    host = createMockHost({ roots: ['C:/ws'], files: { 'C:/ws/a.md': '# A\n' } })
    host.checkWorkspaceLinks = () =>
      Promise.resolve({ broken, orphans, scannedFiles: ORPHANS, truncated: true })
    setHost(host)
    await restoreWorkspace([])
    await checkWorkspaceLinks()
    referencesMode.value = 'health'
    root = document.createElement('div')
    document.body.append(root)
    app = tooltipApp(ReferencesPanel)
    app.mount(root)
    await nextTick()
  })

  afterEach(() => {
    app.unmount()
    setHost(undefined)
    document.body.replaceChildren()
  })

  it('draws the rows on screen only, while the counts are of the whole lists', async () => {
    expect(all('[data-broken-link]').length).toBeGreaterThan(5)
    expect(all('[data-references] *').length).toBeLessThan(500)
    expect(all('[data-row]').length).toBeLessThan(60)
    expect(text(root.querySelector('[data-health-count="broken"]'))).toBe('2000')
    expect(text(root.querySelector('[data-link-health-summary]'))).toBe(
      '2000 broken links in 400 files · 10000 orphans',
    )
    linkHealthTab.value = 'orphans'
    await nextTick()
    expect(all('[data-orphan-file]').length).toBeGreaterThan(15)
    expect(all('[data-references] *').length).toBeLessThan(500)
    expect(all('[data-row]').length).toBeLessThan(60)
    expect(text(root.querySelector('[data-health-count="orphans"]'))).toBe('10000')
  })

  it('ISC-1845: tells the full path of an orphan file on hover', async () => {
    linkHealthTab.value = 'orphans'
    await nextTick()
    const row = all('[data-orphan-file]')[3]
    row?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
    row?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' }))
    await new Promise((resolve) => setTimeout(resolve, SLOW_HINT_DELAY + 50))
    await nextTick()
    expect(text(document.body.querySelector('[data-hover-hint]'))).toContain(orphans[3])
    expect(root.querySelector('[title]')).toBeNull()
  })

  it('shows each file above its own links, also in the middle of the list', async () => {
    const inOrder = (): void => {
      const rows = all('[data-row]')
      expect(rows.length).toBeGreaterThan(10)
      for (const row of rows) {
        const n = Number(row.dataset.row)
        const group = Math.floor(n / (LINKS_PER_FILE + 1))
        const at = n % (LINKS_PER_FILE + 1)
        expect(text(row)).toBe(
          at === 0
            ? `file-${pad(group)}.mddocs/`
            : `Line ${String(at + 2)}: gone-${pad(group * LINKS_PER_FILE + at - 1)}.mdMissing file`,
        )
      }
    }
    inOrder()
    await scrollTo(40_000)
    inOrder()
  })

  it('reaches the last row, and says after it that there are more', async () => {
    await scrollTo(10_000_000)
    expect(text(all('[data-broken-link]').at(-1))).toContain(`gone-${pad(BROKEN - 1)}.md`)
    const note = root.querySelector('[data-broken-truncated]')
    expect(text(note)).toContain('there are more')
    expect(note?.previousElementSibling?.contains(all('[data-row]').at(-1) ?? null)).toBe(true)
    linkHealthTab.value = 'orphans'
    await nextTick()
    await scrollTo(10_000_000)
    expect(text(all('[data-orphan-file]').at(-1))).toContain(`orphan-${pad(ORPHANS - 1)}.md`)
  })

  it('starts at the top after a change of section or filter, and never shows an empty list', async () => {
    linkHealthTab.value = 'orphans'
    await nextTick()
    await scrollTo(200_000)
    expect(all('[data-row="0"]')).toHaveLength(0)
    healthSearchQuery.value = 'orphan-0000?'
    await nextTick()
    expect(all('[data-orphan-file]').map((row) => text(row).slice(0, 15))).toEqual(
      Array.from({ length: 10 }, (_, n) => `orphan-${pad(n)}.md`),
    )
    healthSearchQuery.value = ''
    await nextTick()
    expect(scroller().scrollTop).toBe(0)
    expect(all('[data-row="0"]')).toHaveLength(1)
    await scrollTo(200_000)
    linkHealthTab.value = 'broken'
    await nextTick()
    expect(all('[data-row="0"]')).toHaveLength(1)
  })

  it('keeps its place when the links are checked again, also when far fewer are left', async () => {
    linkHealthTab.value = 'orphans'
    await nextTick()
    await scrollTo(140_000)
    const before = scroller()
    // A list that is emptied while the links are checked loses its place in a real browser.
    const checking = checkWorkspaceLinks()
    await nextTick()
    expect(text(root.querySelector('[data-link-health-summary]'))).toContain('Checking')
    expect(all('[data-row="5000"]')).toHaveLength(1)
    expect(text(root.querySelector('[data-health-count="orphans"]'))).toBe('10000')
    await checking
    await nextTick()
    expect(scroller()).toBe(before)
    expect(scroller().scrollTop).toBe(140_000)
    expect(all('[data-row="5000"]')).toHaveLength(1)
    // The browser moves the scroller only after the shorter list is drawn.
    orphans = orphans.slice(0, 100)
    await checkWorkspaceLinks()
    await nextTick()
    expect(text(all('[data-orphan-file]').at(-1))).toContain(`orphan-${pad(99)}.md`)
  })

  it('has a link for Tab on both sides of a file name, which takes no focus', async () => {
    // Row 5 is the last link of the first file, row 6 the name of the second, row 7 its first link.
    all('[data-row="5"] button')[0]?.focus()
    await scrollTo(40_000)
    expect(all('[data-row="7"] [data-broken-link]')).toHaveLength(1)
    all('[data-row="7"] button')[0]?.focus()
    await nextTick()
    expect(all('[data-row="5"] [data-broken-link]')).toHaveLength(1)
  })

  it('keeps the focused row and the ones beside it, for Tab, while they are scrolled away', async () => {
    linkHealthTab.value = 'orphans'
    await nextTick()
    const row = all('[data-row="3"] button')[0]
    row?.focus()
    await scrollTo(140_000)
    expect(document.activeElement).toBe(row)
    const drawn = all('[data-row]').map((element) => Number(element.dataset.row))
    expect(drawn.slice(0, 5)).toEqual([1, 2, 3, 4, 5])
    expect(drawn).toEqual([...new Set(drawn)].sort((a, b) => a - b))
    expect(all('[data-row]').length).toBeLessThan(60)
    await scrollTo(0)
    expect(document.activeElement).toBe(row)
    expect(all('[data-row="3"]')).toHaveLength(1)
    // Tab lands on the last row drawn: the one after it is there before the next key.
    const last = all('[data-row]').at(-1)
    const next = String(Number(last?.dataset.row) + 1)
    last?.querySelector('button')?.focus()
    await nextTick()
    expect(all(`[data-row="${next}"]`)).toHaveLength(1)
    row?.focus()
    // Without the focus it goes like any other row.
    row?.blur()
    await scrollTo(140_000)
    expect(all('[data-row="3"]')).toHaveLength(0)
  })
})
