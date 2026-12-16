// @vitest-environment jsdom
/**
 * Menus that do not fit (P9.3-T53): the bar keeps as many names as its room allows and folds the
 * rest into a trailing `…` menu. jsdom has no layout, so the room and the width of each name are
 * stubbed, and a stand-in ResizeObserver lets a test change them the way a resize would.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { fitCount, MORE_MENU } from '@/shell/menuFit'
import { buildMenuBar } from '@/shell/menuModel'
import { menuOpen, openMenuName } from '@/shell/menuState'
import TitleBar from '@/shell/TitleBar.vue'
import { clearCommands } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'
import '../helpers/tooltips'

/** The width each name takes in the stub layout, `…` last. They add up to 437 for the eight. */
const NAME_WIDTHS: Record<string, number> = {
  File: 47,
  Edit: 49,
  Find: 53,
  View: 57,
  Go: 42,
  Format: 73,
  Tools: 61,
  Help: 55,
  [MORE_MENU]: 36,
}

let slotWidth = 0
let nameScale = 1
let rulerReads = 0
const watchers: { callback: ResizeObserverCallback; target: Element }[] = []
let restoreLayout: (() => void) | undefined

/** Gives the bar `width` pixels of room, and stands in for the layout and the ResizeObserver. */
function stubLayout(width: number): void {
  slotWidth = width
  nameScale = 1
  rulerReads = 0
  watchers.length = 0
  const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  const rect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')
    ?.value as (this: Element) => DOMRect
  const observer = globalThis.ResizeObserver
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.hasAttribute('data-menu-slot') ? slotWidth : 0
    },
  })
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    if (this.parentElement?.hasAttribute('data-menu-ruler') !== true) return rect.call(this)
    rulerReads++
    const size = (NAME_WIDTHS[this.textContent.trim()] ?? 0) * nameScale
    return {
      width: size,
      height: 0,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: size,
      bottom: 0,
      toJSON: () => ({}),
    }
  }
  globalThis.ResizeObserver = class {
    private readonly callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback
    }
    observe(target: Element): void {
      watchers.push({ callback: this.callback, target })
    }
    unobserve(): void {
      // the stand-in only records what is observed
    }
    disconnect(): void {
      // and never ends
    }
  }
  restoreLayout = () => {
    if (clientWidth === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
    else Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth)
    Element.prototype.getBoundingClientRect = rect
    globalThis.ResizeObserver = observer
  }
}

/** Tells the bar its room changed, as the browser would after a resize. */
async function resizeTo(width: number): Promise<void> {
  slotWidth = width
  fire('data-menu-slot')
  await settle()
}

function fire(attribute: string): void {
  for (const watcher of watchers.filter((one) => one.target.hasAttribute(attribute))) {
    watcher.callback([], {} as ResizeObserver)
  }
}

let mounted: { app: App; root: HTMLElement } | undefined
let removeCommands: (() => void) | undefined

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined
  removeCommands = registerDefaultCommands()
  showSidebar('folders')
})

afterEach(() => {
  openMenuName.value = ''
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  restoreLayout?.()
  restoreLayout = undefined
  removeCommands?.()
  clearCommands()
  resetDocuments()
  resetWorkbench()
  resetSidebar()
  setHost(undefined)
})

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountBar(onSelect: (id: string) => void = () => undefined): Promise<void> {
  setHost(createMockHost({ files: { '/w/a.md': 'a' } }))
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(TooltipProvider, { delayDuration: 0 }, () =>
        h(TitleBar, { menus: buildMenuBar('other'), onMenuSelect: onSelect }),
      ),
  })
  app.mount(root)
  mounted = { app, root }
  await settle()
}

async function openBar(): Promise<void> {
  await mountBar()
  document.querySelector<HTMLElement>('[data-menu-button]')?.click()
  await settle()
}

const names = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[data-menu-trigger]')].map(
    (trigger) => trigger.dataset.menuTrigger ?? '',
  )

const trigger = (name: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('[data-menu-trigger]')].find(
    (one) => one.dataset.menuTrigger === name,
  )

const subRows = (): string[] =>
  [...document.querySelectorAll<HTMLElement>('[data-menu-sub]')].map(
    (row) => row.dataset.menuSub ?? '',
  )

function press(target: Element, key: string, init: KeyboardEventInit = {}): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  )
}

function hover(name: string): void {
  const one = trigger(name)
  one?.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
  one?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
}

const ALL = ['File', 'Edit', 'Find', 'View', 'Go', 'Format', 'Tools', 'Help']

describe('fitCount', () => {
  const widths = [47, 49, 53, 57, 42, 73, 61, 55]

  it('keeps every menu when they fit, and when nothing has been measured', () => {
    expect(fitCount(437, widths, 36)).toBe(8)
    expect(fitCount(900, widths, 36)).toBe(8)
    expect(fitCount(0, widths, 36)).toBe(8)
    expect(fitCount(300, [0, 0, 0], 0)).toBe(3)
    expect(fitCount(300, [], 36)).toBe(0)
  })

  it('keeps the names that leave room for the … name, and at least the first', () => {
    expect(fitCount(436, widths, 36)).toBe(7)
    expect(fitCount(290, widths, 36)).toBe(5)
    expect(fitCount(283, widths, 36)).toBe(4)
    expect(fitCount(83, widths, 36)).toBe(1)
    expect(fitCount(80, widths, 36)).toBe(1)
    expect(fitCount(10, widths, 36)).toBe(1)
  })
})

describe('ISC-1373: menus that do not fit fold into …', () => {
  it('shows all eight and no … when they fit', async () => {
    stubLayout(600)
    await openBar()
    expect(names()).toEqual(ALL)
  })

  it('shows five and … at a width that fits five', async () => {
    stubLayout(290)
    await openBar()
    expect(names()).toEqual(['File', 'Edit', 'Find', 'View', 'Go', MORE_MENU])
  })

  it('shows File and … at a width that fits one', async () => {
    stubLayout(80)
    await openBar()
    expect(names()).toEqual(['File', MORE_MENU])
  })

  it('lists the folded menus as submenus of … in bar order', async () => {
    stubLayout(290)
    await openBar()
    hover(MORE_MENU)
    await settle()
    expect(openMenuName.value).toBe(MORE_MENU)
    expect(subRows()).toEqual(['Format', 'Tools', 'Help'])
  })

  it('opens … with Help open on Alt+H at the narrowest', async () => {
    stubLayout(80)
    const { installKeybindings } = await import('@/workbench/keyboard')
    const remove = installKeybindings(window, 'other')
    try {
      await mountBar()
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'h',
          code: 'KeyH',
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
      await settle()
      await new Promise((resolve) => setTimeout(resolve, 60))
      await settle()
      expect(openMenuName.value).toBe('Help')
      expect(names()).toEqual(['File', MORE_MENU])
      expect(trigger(MORE_MENU)?.getAttribute('aria-expanded')).toBe('true')
      const help = document.querySelector<HTMLElement>('[data-menu-sub="Help"]')
      expect(help?.getAttribute('data-state')).toBe('open')
      expect(document.querySelector(`[data-menu-item="${COMMAND_IDS.about}"]`)).not.toBeNull()
    } finally {
      remove()
    }
  })

  it('opens a folded menu from inside … when … is already open', async () => {
    stubLayout(290)
    await openBar()
    hover(MORE_MENU)
    await settle()
    const { openMenuByAlt } = await import('@/shell/menuState')
    openMenuByAlt('Tools')
    await settle()
    await new Promise((resolve) => setTimeout(resolve, 60))
    await settle()
    expect(trigger(MORE_MENU)?.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-menu-sub="Tools"]')?.getAttribute('data-state')).toBe(
      'open',
    )
  })

  it('reaches … with Right as one menu, and File again after it', async () => {
    stubLayout(290)
    await openBar()
    openMenuName.value = 'Go'
    await settle()
    press(document.querySelector('[data-menu-content]') ?? document.body, 'ArrowRight')
    await settle()
    expect(openMenuName.value).toBe(MORE_MENU)
    press(document.querySelector('[data-menu-content]') ?? document.body, 'ArrowRight')
    await settle()
    expect(openMenuName.value).toBe('File')
    press(document.querySelector('[data-menu-content]') ?? document.body, 'ArrowLeft')
    await settle()
    expect(openMenuName.value).toBe(MORE_MENU)
  })

  it('runs an item of a folded menu and closes the bar', async () => {
    stubLayout(80)
    const picked: string[] = []
    await mountBar((id) => picked.push(id))
    document.querySelector<HTMLElement>('[data-menu-button]')?.click()
    await settle()
    hover(MORE_MENU)
    await settle()
    const help = document.querySelector<HTMLElement>('[data-menu-sub="Help"]')
    help?.focus()
    press(help ?? document.body, 'ArrowRight')
    await settle()
    document.querySelector<HTMLElement>(`[data-menu-item="${COMMAND_IDS.about}"]`)?.click()
    await settle()
    expect(picked).toEqual([COMMAND_IDS.about])
    expect(menuOpen.value).toBe(false)
  })
})

describe('ISC-1374: the fold follows the width without a layout loop', () => {
  it('follows the room back and forth, and reads the names once', async () => {
    stubLayout(600)
    await openBar()
    const reads = rulerReads
    expect(reads).toBe(Object.keys(NAME_WIDTHS).length)
    await resizeTo(250)
    expect(names()).toEqual(['File', 'Edit', 'Find', 'View', MORE_MENU])
    await resizeTo(600)
    expect(names()).toEqual(ALL)
    await resizeTo(140)
    expect(names()).toEqual(['File', 'Edit', MORE_MENU])
    await resizeTo(250)
    expect(names()).toEqual(['File', 'Edit', 'Find', 'View', MORE_MENU])
    expect(rulerReads).toBe(reads)
  })

  it('reads the names again when a font change resizes them', async () => {
    stubLayout(437)
    await openBar()
    expect(names()).toEqual(ALL)
    const reads = rulerReads
    nameScale = 1.2
    fire('data-menu-ruler')
    await settle()
    expect(rulerReads).toBe(reads + Object.keys(NAME_WIDTHS).length)
    expect(names().at(-1)).toBe(MORE_MENU)
    expect(names().length).toBeLessThan(ALL.length)
  })

  it('cannot be sized by its own names, so a fold never moves the room it measures', async () => {
    stubLayout(250)
    await openBar()
    const slot = document.querySelector('[data-menu-slot]')
    expect(slot?.className).toContain('flex-1')
    expect(slot?.className).toContain('min-w-0')
    expect(slot?.className).toContain('overflow-hidden')
    const before = names().join()
    fire('data-menu-slot')
    fire('data-menu-slot')
    await settle()
    expect(names().join()).toBe(before)
  })

  it('does nothing without a layout: every menu stays', async () => {
    await openBar()
    expect(names()).toEqual(ALL)
  })
})
