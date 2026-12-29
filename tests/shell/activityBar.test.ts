// @vitest-environment jsdom
/**
 * Vertical activity strip (P9.3-T71, ISC-1429, ISC-1430, ISC-1431): always-visible icon-only strip
 * on the left edge of the workspace for Folders, Search, Outline, and temporary References, with
 * right-side delayed HoverHint tooltips and click-to-toggle collapse.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { resetDocuments } from '@/documents/store'
import { closeReferences, referencesState, resetReferences } from '@/features/references/store'
import { filtersOpen, resetSearch, searchOptions } from '@/features/search/store'
import { resetTree, restoreWorkspace, select } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import ActivityBar from '@/shell/ActivityBar.vue'
import AppShell from '@/shell/AppShell.vue'
import { clearCommands } from '@/workbench/commands'
import { resetFind } from '@/workbench/find'
import {
  resetSidebar,
  showSidebar,
  sidebarPanel,
  sidebarVisible,
  toggleSidebar,
} from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'
import { tooltipApp } from '../helpers/tooltips'

let mounted: { app: App; root: HTMLElement } | undefined

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

async function hover(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error('nothing to hover')
  element.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
  await flush()
}

async function unhover(element: Element | null | undefined): Promise<void> {
  if (!element) return
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  element.dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }))
  await flush()
}

function hintText(): string | undefined {
  const box = document.body.querySelector('[data-hover-hint]')
  if (!box) return undefined
  const hidden = box.querySelector('[role="tooltip"]')?.textContent ?? ''
  return box.textContent.slice(0, box.textContent.length - hidden.length).trim()
}

function hintSide(): string | null {
  return document.body.querySelector('[data-hover-hint]')?.getAttribute('data-side') ?? null
}

function tabButtons(root: ParentNode): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('[data-activity-bar] [data-sidebar-tab]')]
}

function tabButton(root: ParentNode, id: string): HTMLButtonElement {
  const found = root.querySelector<HTMLButtonElement>(
    `[data-activity-bar] [data-sidebar-tab="${id}"]`,
  )
  if (found === null) throw new Error(`missing activity bar button "${id}"`)
  return found
}

async function mountShell(
  files: Record<string, string> = { '/work/a.md': '# A', '/work/notes/b.md': '# B' },
  roots: string[] = ['/work'],
): Promise<HTMLElement> {
  setHost(createMockHost({ files, roots }))
  await restoreWorkspace([])
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(AppShell)
  app.mount(root)
  mounted = { app, root }
  await flush()
  return root
}

async function mountBar(): Promise<HTMLElement> {
  setHost(createMockHost({ files: {}, roots: [] }))
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(ActivityBar)
  app.mount(root)
  mounted = { app, root }
  await flush()
  return root
}

beforeEach(() => {
  resetTree()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  resetSearch()
  resetReferences()
  resetFind()
  clearCommands()
})

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  clearCommands()
  setHost(undefined)
  resetTree()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  resetSearch()
  resetReferences()
  resetFind()
})

describe('vertical activity strip presence and items (ISC-1429)', () => {
  it('mounts on the left of AppShell with Folders, Search and Outline, and stays mounted when sidebar is collapsed', async () => {
    const root = await mountShell()
    const bar = root.querySelector('[data-activity-bar]')
    const sidebar = root.querySelector('aside[aria-label="Sidebar"]')
    expect(bar).not.toBeNull()
    expect(sidebar).not.toBeNull()
    expect(bar?.compareDocumentPosition(sidebar!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(tabButtons(root).map((b) => b.dataset.sidebarTab)).toEqual([
      'folders',
      'search',
      'outline',
      'references',
    ])

    toggleSidebar()
    await flush()
    expect(sidebarVisible.value).toBe(false)
    expect(root.querySelector('aside[aria-label="Sidebar"]')).toBeNull()
    expect(root.querySelector('[data-activity-bar]')).not.toBeNull()
    expect(tabButtons(root).map((b) => b.dataset.sidebarTab)).toEqual([
      'folders',
      'search',
      'outline',
      'references',
    ])
  })

  it('keeps the References icon permanently visible in the activity bar (ISC-1793)', async () => {
    const root = await mountShell()
    expect(tabButtons(root).map((b) => b.dataset.sidebarTab)).toEqual([
      'folders',
      'search',
      'outline',
      'references',
    ])

    referencesState.value = { phase: 'searching', target: '/work/a.md' }
    await flush()
    expect(tabButtons(root).map((b) => b.dataset.sidebarTab)).toEqual([
      'folders',
      'search',
      'outline',
      'references',
    ])

    closeReferences()
    await flush()
    expect(tabButtons(root).map((b) => b.dataset.sidebarTab)).toEqual([
      'folders',
      'search',
      'outline',
      'references',
    ])
  })
})

describe('activity strip tooltips (ISC-1430)', () => {
  it('shows a right-side HoverHint with the panel name for each icon and carries no native title', async () => {
    referencesState.value = { phase: 'searching', target: '/work/a.md' }
    const root = await mountBar()
    const expected: readonly [string, string][] = [
      ['folders', 'Folders'],
      ['search', 'Search'],
      ['outline', 'Outline'],
      ['references', 'References'],
    ]

    for (const [id, label] of expected) {
      const btn = tabButton(root, id)
      expect(btn.hasAttribute('title')).toBe(false)
      expect(btn.getAttribute('aria-label')).toBe(label)
      await hover(btn)
      expect(hintText()).toBe(label)
      expect(hintSide()).toBe('right')
      await unhover(btn)
    }
  })
})

describe('activity strip click behavior and titlebar toggle (ISC-1431)', () => {
  it('switches panels on inactive click, collapses on active click, and reopens on click while collapsed', async () => {
    const root = await mountShell()
    expect(sidebarVisible.value).toBe(true)
    expect(sidebarPanel.value).toBe('folders')
    expect(tabButton(root, 'folders').getAttribute('aria-pressed')).toBe('true')
    expect(tabButton(root, 'search').getAttribute('aria-pressed')).toBe('false')

    // Click inactive Search icon -> switches to Search
    tabButton(root, 'search').click()
    await flush()
    expect(sidebarVisible.value).toBe(true)
    expect(sidebarPanel.value).toBe('search')
    expect(tabButton(root, 'search').getAttribute('aria-pressed')).toBe('true')
    expect(tabButton(root, 'folders').getAttribute('aria-pressed')).toBe('false')

    // Click active Search icon while open -> collapses sidebar
    tabButton(root, 'search').click()
    await flush()
    expect(sidebarVisible.value).toBe(false)
    expect(tabButton(root, 'search').getAttribute('aria-pressed')).toBe('false')

    // Click Outline while collapsed -> opens sidebar on Outline
    tabButton(root, 'outline').click()
    await flush()
    expect(sidebarVisible.value).toBe(true)
    expect(sidebarPanel.value).toBe('outline')
    expect(tabButton(root, 'outline').getAttribute('aria-pressed')).toBe('true')

    // Titlebar toggle button stays present and functional
    const titleToggle = root.querySelector<HTMLButtonElement>('[data-sidebar-toggle]')
    expect(titleToggle).not.toBeNull()
    titleToggle?.click()
    await flush()
    expect(sidebarVisible.value).toBe(false)
    titleToggle?.click()
    await flush()
    expect(sidebarVisible.value).toBe(true)
  })

  it('triggers folder search scoping (P9.3-T70) when clicking the Search icon', async () => {
    const root = await mountShell()
    select('/work/notes', '/work')
    tabButton(root, 'search').click()
    await flush()

    expect(sidebarPanel.value).toBe('search')
    expect(searchOptions.value.include).toBe('./notes')
    expect(filtersOpen.value).toBe(true)
  })
})

describe('activity strip active and inactive styling (P9.3-T76, ISC-1444, ISC-1445)', () => {
  const strokeOf = (button: HTMLElement): string | null =>
    button.querySelector('svg')?.getAttribute('stroke-width') ?? null

  it('marks the active icon with a heavier line and a fill, and no left primary bar', async () => {
    const root = await mountBar()
    showSidebar('outline')
    await flush()
    const active = tabButton(root, 'outline')
    expect(active.className).toContain('bg-sidebar-accent')
    expect(active.className).toContain('text-sidebar-accent-foreground')
    expect(active.className).not.toContain('text-muted-foreground')
    expect(strokeOf(active)).toBe('2')
    for (const button of tabButtons(root)) {
      expect(button.className).not.toContain('before:')
      expect(button.className).not.toContain('bg-primary')
    }
  })

  it('mutes the inactive icons and gives them a lighter line', async () => {
    const root = await mountBar()
    showSidebar('outline')
    await flush()
    for (const id of ['folders', 'search']) {
      const inactive = tabButton(root, id)
      expect(inactive.className).toContain('text-muted-foreground/60')
      expect(strokeOf(inactive)).toBe('1.75')
    }
  })

  it('mutes every icon while the sidebar is collapsed', async () => {
    const root = await mountBar()
    showSidebar('outline')
    toggleSidebar()
    await flush()
    expect(sidebarVisible.value).toBe(false)
    for (const button of tabButtons(root)) {
      expect(button.className).toContain('text-muted-foreground/60')
      expect(button.className).not.toContain('before:')
      expect(strokeOf(button)).toBe('1.75')
    }
  })
})
