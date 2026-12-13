// @vitest-environment jsdom
/**
 * The status bar shows the active file and messages, and nothing about the operating system (UAT:
 * "windows" in the corner was noise). The OS name is still asked for by the tree, which needs it
 * to compare paths, so only the bar's text is pinned here.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { resetDocuments } from '@/documents/store'
import StatusBar from '@/shell/StatusBar.vue'
import { reportError } from '@/shell/toasts'
import { findCounts } from '@/workbench/find'
import { resetWorkbench, workbenchLayout } from '@/workbench/store'

let mounted: { app: App; root: HTMLElement } | undefined

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  resetDocuments()
  resetWorkbench()
  findCounts.clear()
})

describe('the status bar (UAT round 2)', () => {
  async function mountBar(): Promise<HTMLElement> {
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp(StatusBar)
    app.mount(root)
    mounted = { app, root }
    await nextTick()
    return root
  }

  it('has a line over it in the color of the split between panes (ISC-1266)', async () => {
    const root = await mountBar()
    const bar = root.querySelector('footer')
    expect(bar?.classList.contains('border-t')).toBe(true)
    expect(bar?.classList.contains('border-handle')).toBe(true)
  })

  it('is 30px tall: 24px with 3px more above and below its text (ISC-1279)', async () => {
    const root = await mountBar()
    const bar = root.querySelector('footer')
    // The height is the `statusbar` spacing token, not a padding class, so the bar and the Theme preview's miniature agree.
    expect(bar?.classList.contains('h-statusbar')).toBe(true)
    expect(bar?.className).not.toMatch(/\bp[yt]-/)
    const tokens = readFileSync(resolve(import.meta.dirname, '../../src/styles/tokens.css'), 'utf8')
    expect(/--spacing-statusbar:\s*1\.875rem;/.test(tokens)).toBe(true)
    // 1.875rem is 30px at the 16px root (24px of bar, 3px above and 3px below).
    expect(1.875 * 16).toBe(24 + 3 + 3)
    const mini = readFileSync(
      resolve(import.meta.dirname, '../../src/features/themes/preview/MiniApp.vue'),
      'utf8',
    )
    expect(mini).toMatch(/\bh-statusbar\b/)
  })

  it('holds one text and no operating system name', async () => {
    const root = await mountBar()
    expect([...root.querySelectorAll('footer > *')]).toHaveLength(1)
    expect(root.textContent?.toLowerCase()).not.toMatch(/windows|macos|linux|browser/)
  })

  it('no longer names the file: the title bar does, and the status bar is empty with no message', async () => {
    const root = await mountBar()
    expect(root.textContent.trim()).toBe('')
  })

  it('shows the match count of the focused pane, and does not show a reported problem', async () => {
    const root = await mountBar()
    const pane = workbenchLayout.value.activePane
    findCounts.set(pane, '3 of 12')
    findCounts.set('another-pane', '9 results')
    await nextTick()
    expect(root.textContent.trim()).toBe('3 of 12')
    // A thing that went wrong is a toast now; the bar does not show it.
    reportError('Could not open x.md')
    await nextTick()
    expect(root.textContent.trim()).toBe('3 of 12')
    findCounts.clear()
    await nextTick()
    expect(root.textContent.trim()).toBe('')
  })

  it('takes no platform prop', () => {
    const props = (StatusBar as { props?: Record<string, unknown> }).props ?? {}
    expect(Object.keys(props)).not.toContain('platformName')
  })
})
