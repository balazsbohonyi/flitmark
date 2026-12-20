// @vitest-environment jsdom
/**
 * The drawn tree beside the auto-reveal (P9.3-T38): ISC-1314 (the tree is on the file when it is
 * shown later) and ISC-1318 (a drag holds the reveal). `autoReveal.test.ts` drives the store; this
 * mounts `FileTree.vue`, which tells the store when it is drawn, meets the scroll it missed and
 * tells it about a drag.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { tooltipApp } from '../helpers/tooltips'
import { resetDocuments } from '@/documents/store'
import { ROW_HEIGHT } from '@/features/tree/model'
import FileTree from '@/features/tree/FileTree.vue'
import {
  autoRevealPath,
  resetTree,
  restoreWorkspace,
  selectedPath,
  takeUnheardScroll,
  treeDragging,
} from '@/features/tree/store'
import { resetSettings } from '@/lib/settings'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { resetWorkbench } from '@/workbench/store'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

async function flush(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await settle()
    await nextTick()
  }
}

let mounted: { app: App; root: HTMLElement } | undefined

function mountTree(): HTMLElement {
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(FileTree)
  app.mount(root)
  mounted = { app, root }
  return root
}

/** A folder long enough that a file in its middle is below the first screen of rows. */
function longFolder(): Record<string, string> {
  const files: Record<string, string> = {}
  for (let index = 0; index < 300; index++)
    files[`/big/a${String(index).padStart(3, '0')}/x.md`] = ''
  files['/big/m/note.md'] = ''
  files['/big/z.md'] = ''
  return files
}

beforeEach(() => {
  resetTree()
  resetDocuments()
  resetWorkbench()
  resetSettings()
})

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  Reflect.deleteProperty(document, 'elementFromPoint')
  document.body.replaceChildren()
  setHost(undefined)
  resetTree()
  resetSettings()
})

describe('a tree drawn after the reveal (ISC-1314)', () => {
  it('scrolls to the file the reveal selected while the sidebar was elsewhere', async () => {
    setHost(createMockHost({ files: longFolder(), roots: ['/big'] }))
    await restoreWorkspace([])
    await flush()
    await autoRevealPath('/big/m/note.md')
    await flush()
    expect(selectedPath.value).toBe('/big/m/note.md')
    const root = mountTree()
    await flush()
    const scroller = root.querySelector<HTMLElement>('[data-file-tree]')
    if (scroller === null) throw new Error('no tree')
    expect(scroller.scrollTop).toBeGreaterThan(ROW_HEIGHT * 100)
    expect(takeUnheardScroll()).toBeNull()
  })

  it('keeps nothing for itself while it is drawn: it hears the request', async () => {
    setHost(createMockHost({ files: longFolder(), roots: ['/big'] }))
    await restoreWorkspace([])
    await flush()
    const root = mountTree()
    await flush()
    await autoRevealPath('/big/m/note.md')
    await flush()
    const scroller = root.querySelector<HTMLElement>('[data-file-tree]')
    if (scroller === null) throw new Error('no tree')
    expect(scroller.scrollTop).toBeGreaterThan(ROW_HEIGHT * 100)
    expect(takeUnheardScroll()).toBeNull()
  })

  it('asks again for a tree taken away and drawn once more', async () => {
    setHost(createMockHost({ files: longFolder(), roots: ['/big'] }))
    await restoreWorkspace([])
    await flush()
    mountTree()
    await flush()
    mounted?.app.unmount()
    mounted?.root.remove()
    mounted = undefined
    await autoRevealPath('/big/m/note.md')
    await flush()
    expect(takeUnheardScroll()).toMatchObject({ path: '/big/m/note.md' })
  })
})

describe('a row dragged in the tree (ISC-1318)', () => {
  it('holds the reveal until the drag ends', async () => {
    setHost(
      createMockHost({
        files: { '/work/a.md': '', '/work/b.md': '', '/work/sub/c.md': '' },
        roots: ['/work'],
      }),
    )
    await restoreWorkspace(['/work'])
    await flush()
    const root = mountTree()
    await flush()
    Object.assign(document, { elementFromPoint: () => null })
    const row = root.querySelector<HTMLElement>('[data-row-path="/work/a.md"]')
    if (row === null) throw new Error('no row')
    row.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 60, clientY: 80 }),
    )
    expect(treeDragging.value).toBe(false)
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 80 }))
    expect(treeDragging.value).toBe(true)
    await autoRevealPath('/work/sub/c.md')
    await flush()
    expect(selectedPath.value).toBe('/work/a.md')
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 80 }))
    expect(treeDragging.value).toBe(false)
    await autoRevealPath('/work/sub/c.md')
    await flush()
    expect(selectedPath.value).toBe('/work/sub/c.md')
  })
})
