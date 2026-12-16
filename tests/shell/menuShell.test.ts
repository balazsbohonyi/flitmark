// @vitest-environment jsdom
/**
 * The menu bar in the whole shell (P9.3-T51): every way of opening it looks at what it shows
 * again, and a window that loses the focus takes the bar away.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { recentLists } from '@/documents/recent'
import { resetDocuments } from '@/documents/store'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import AppShell from '@/shell/AppShell.vue'
import { menuOpen, openMenuByAlt, openMenuName, toggleMenu } from '@/shell/menuState'
import { resetWorkbench } from '@/workbench/store'

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  Element.prototype.scrollIntoView = () => undefined
})

let mounted: { app: App; root: HTMLElement } | undefined
let host: MockHost

afterEach(() => {
  openMenuName.value = ''
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
  resetDocuments()
  resetWorkbench()
  recentLists.value = { files: [], folders: [] }
  setHost(undefined)
})

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountShell(): Promise<void> {
  host = createMockHost({ files: { '/w/a.md': 'a' } })
  setHost(host)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(TooltipProvider, null, () => h(AppShell)) })
  app.mount(root)
  mounted = { app, root }
  await settle()
}

describe('ISC-1362: the window losing the focus closes the bar', () => {
  it('closes an open menu on blur', async () => {
    await mountShell()
    toggleMenu()
    await settle()
    expect(menuOpen.value).toBe(true)
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(8)
    window.dispatchEvent(new Event('blur'))
    await settle()
    expect(menuOpen.value).toBe(false)
    expect(document.querySelectorAll('[data-menu-trigger]')).toHaveLength(0)
  })
})

describe('the menus are looked at again on every way in', () => {
  it.each([
    ['the shortcut for the menu', () => toggleMenu()],
    ['Alt with a letter', () => openMenuByAlt('File')],
  ])('reads the recent lists once, after %s', async (_name, open) => {
    await mountShell()
    host.recent.files.push('/w/a.md')
    expect(recentLists.value.files).toEqual([])
    open()
    await settle()
    expect(recentLists.value.files).toEqual(['/w/a.md'])
  })
})
