// @vitest-environment jsdom
/**
 * SidebarFrame single-title heading (P9.3-T71, ISC-1432) and minimum width handling (refined
 * ISC-636): the sidebar header shows only the active panel's title (plus the close button on
 * References) with no horizontal tab strip. The sidebar keeps a `SIDEBAR_MIN` (192 px) floor and
 * grows past it if the header's title and actions ever measure wider (e.g. large UI font or zoom).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, type App } from 'vue'
import { referencesState, resetReferences } from '@/features/references/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import SidebarFrame from '@/shell/SidebarFrame.vue'
import {
  SIDEBAR_DEFAULT,
  SIDEBAR_MIN,
  resetSidebar,
  setSidebarWidth,
  showSidebar,
  sidebarMinimum,
  sidebarPanel,
  sidebarWidth,
} from '@/workbench/sidebar'
import { tooltipApp } from '../helpers/tooltips'

const WINDOW = 1200

const WIDTHS = {
  title: 56.6,
  actions: 0,
}

let app: App | undefined
let root: HTMLElement | undefined

function widthOf(element: Element): number {
  if (element.hasAttribute('data-sidebar-title')) return WIDTHS.title
  if (element.hasAttribute('data-sidebar-actions')) return WIDTHS.actions
  return 0
}

beforeEach(async () => {
  WIDTHS.title = 56.6
  WIDTHS.actions = 0
  resetSidebar()
  resetReferences()
  setHost(createMockHost({ files: {}, roots: [] }))
  Object.defineProperty(window, 'innerWidth', { value: WINDOW, configurable: true })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const width = this.tagName === 'ASIDE' ? (sidebarWidth.value ?? SIDEBAR_DEFAULT) : widthOf(this)
    return { width, height: 0, left: 0, right: width, top: 0, bottom: 0, x: 0, y: 0 } as DOMRect
  })
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    () =>
      ({
        paddingLeft: '12px',
        paddingRight: '12px',
        columnGap: '8px',
        borderLeftWidth: '0px',
        borderRightWidth: '1px',
      }) as unknown as CSSStyleDeclaration,
  )
  root = document.createElement('div')
  document.body.append(root)
  app = tooltipApp(SidebarFrame)
  app.mount(root)
  await nextTick()
})

afterEach(() => {
  app?.unmount()
  root?.remove()
  app = undefined
  vi.restoreAllMocks()
  setHost(undefined)
  resetSidebar()
  resetReferences()
  document.body.innerHTML = ''
})

const aside = (): HTMLElement => {
  const found = root?.querySelector('aside')
  if (found === null || found === undefined) throw new Error('no sidebar')
  return found
}
const handle = (): HTMLElement => {
  const found = root?.querySelector<HTMLElement>('[data-sidebar-handle]')
  if (found === null || found === undefined) throw new Error('no handle')
  return found
}
const titleText = (): string =>
  root?.querySelector('[data-sidebar-title]')?.textContent?.trim() ?? ''

function pointer(type: string, x: number): PointerEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0 })
  Object.assign(event, { pointerId: 1 })
  return event as PointerEvent
}

async function dragBy(delta: number): Promise<void> {
  const edge = handle()
  edge.setPointerCapture = () => undefined
  edge.dispatchEvent(pointer('pointerdown', 240))
  edge.dispatchEvent(pointer('pointermove', 240 + delta))
  edge.dispatchEvent(pointer('pointerup', 240 + delta))
  await nextTick()
}

async function arrow(key: string): Promise<void> {
  handle().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await nextTick()
}

async function settle(): Promise<void> {
  for (let tick = 0; tick < 4; tick++) await nextTick()
}

describe('single-title sidebar heading (ISC-1432)', () => {
  it('renders no horizontal tab strip inside SidebarFrame', () => {
    expect(root?.querySelectorAll('[data-sidebar-tab]')).toHaveLength(0)
  })

  it('shows only the active panel title for Folders, Search, Outline and References', async () => {
    expect(titleText()).toBe('Folders')
    expect(root?.querySelector('[aria-label="Close references"]')).toBeNull()

    showSidebar('search')
    await settle()
    expect(titleText()).toBe('Search')
    expect(root?.querySelector('[aria-label="Close references"]')).toBeNull()

    showSidebar('outline')
    await settle()
    expect(titleText()).toBe('Outline')
    expect(root?.querySelector('[aria-label="Close references"]')).toBeNull()

    referencesState.value = { phase: 'searching', target: '/work/a.md' }
    showSidebar('references')
    await settle()
    expect(titleText()).toBe('References')
    const closeBtn = root?.querySelector<HTMLButtonElement>('[aria-label="Close references"]')
    expect(closeBtn).not.toBeNull()
    expect(closeBtn?.hasAttribute('title')).toBe(false)
  })

  it('closes References when its heading close button is clicked', async () => {
    referencesState.value = { phase: 'searching', target: '/work/a.md' }
    showSidebar('references')
    await settle()

    root?.querySelector<HTMLButtonElement>('[aria-label="Close references"]')?.click()
    await settle()
    expect(referencesState.value).toBeNull()
    expect(sidebarPanel.value).toBe('folders')
    expect(titleText()).toBe('Folders')
  })
})

describe('sidebar minimum width (refined ISC-636)', () => {
  it('keeps the SIDEBAR_MIN (192 px) floor when the single-title header measures narrower', () => {
    expect(sidebarMinimum.value).toBe(SIDEBAR_MIN)
    expect(aside().style.minWidth).toBe(`${String(SIDEBAR_MIN)}px`)
  })

  it('grows past SIDEBAR_MIN when the header measures wider, and blocks drag, keys and restore below it', async () => {
    WIDTHS.title = 180.2
    WIDTHS.actions = 24
    // Padding 12+12 + title 180.2 + actions 24 + gap 8 + border 1 = 237.2 -> 238
    window.dispatchEvent(new Event('resize'))
    await settle()
    expect(sidebarMinimum.value).toBe(238)
    expect(aside().style.minWidth).toBe('238px')

    await dragBy(-500)
    expect(sidebarWidth.value).toBe(238)
    expect(aside().style.width).toBe('238px')

    await arrow('ArrowLeft')
    expect(sidebarWidth.value).toBe(238)
    expect(handle().getAttribute('aria-valuemin')).toBe('238')

    setSidebarWidth(150, WINDOW)
    expect(sidebarWidth.value).toBe(238)
  })

  it('resets back to SIDEBAR_MIN when the sidebar is unmounted', async () => {
    WIDTHS.title = 200
    window.dispatchEvent(new Event('resize'))
    await settle()
    expect(sidebarMinimum.value).toBeGreaterThan(SIDEBAR_MIN)

    app?.unmount()
    app = undefined
    expect(sidebarMinimum.value).toBe(SIDEBAR_MIN)
  })
})
