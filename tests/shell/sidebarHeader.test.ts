// @vitest-environment jsdom
/**
 * The sidebar header (P9.1 review, refined in P9.3-T71): its single panel title sits on the same
 * baseline as the editor tab labels beside it, with a reserved right-side area for heading actions.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetReferences } from '@/features/references/store'
import { resetTree } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import SidebarFrame from '@/shell/SidebarFrame.vue'
import { resetSidebar, showSidebar } from '@/workbench/sidebar'

class FakeObserver {
  observe = (): undefined => undefined
  unobserve = (): undefined => undefined
  disconnect = (): undefined => undefined
}
Object.assign(globalThis, { ResizeObserver: FakeObserver })

let mounted: { app: App; root: HTMLElement } | undefined

beforeEach(() => {
  setHost(createMockHost({ files: {}, roots: [] }))
  resetSidebar()
  resetReferences()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () => h(TooltipProvider, { delayDuration: 0 }, () => [h(SidebarFrame)]),
  })
  app.mount(root)
  mounted = { app, root }
})

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  resetTree()
  resetSidebar()
  resetReferences()
  document.body.innerHTML = ''
})

describe('the sidebar header', () => {
  it('aligns its height and baseline with the editor tab strip', () => {
    const header = document.querySelector<HTMLElement>('[data-sidebar-header]')
    expect(header).not.toBeNull()
    const classes = header?.className.split(/\s+/) ?? []
    expect(classes).toContain('h-tabstrip')
    expect(classes).toContain('items-center')
    expect(classes).toContain('justify-between')
    // The tab strip pads its tabs by pt-2. The heading is 12 px against the tabs' 13 px, so
    // 2 px more top padding puts their baselines level.
    expect(readFileSync('src/workbench/TabStrip.vue', 'utf8')).toMatch(/\bpt-2\b/)
    expect(classes).toContain('pt-2.5')
  })

  it('shows only the active panel title on the left and a right-side actions slot', async () => {
    expect(document.querySelectorAll('[data-sidebar-tab]')).toHaveLength(0)
    expect(document.querySelector('[data-sidebar-actions]')).not.toBeNull()

    const cases = [
      ['folders', 'Folders'],
      ['search', 'Search'],
      ['outline', 'Outline'],
    ] as const

    for (const [panel, expected] of cases) {
      showSidebar(panel)
      await nextTick()
      expect(document.querySelector('[data-sidebar-title]')?.textContent?.trim()).toBe(expected)
    }
  })
})
