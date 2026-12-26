// @vitest-environment jsdom
// ISC-1787, ISC-1788, ISC-1789, ISC-1790: themed editor right-click context menu in EditorHost.vue.
import { ensureSyntaxTree } from '@codemirror/language'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { tooltipApp } from '../helpers/tooltips'
import { followerOfTab, openPath, resetDocuments } from '@/documents/store'
import '@/documents/links'
import { isSectionFoldedAtLine } from '@/editor/sectionFold'
import { renameHeadingPrompt, resetHeadingRename } from '@/features/headingRename/store'
import { resetTree, restoreWorkspace } from '@/features/tree/store'
import { blockNativeMenu } from '@/lib/nativeMenu'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'
import { clearCommands, setKeybindingOverrides } from '@/workbench/commands'
import { COMMAND_IDS, registerDefaultCommands } from '@/workbench/defaultCommands'
import EditorHost from '@/workbench/EditorHost.vue'
import { panesOf } from '@/workbench/splitTree'
import { resetWorkbench } from '@/workbench/store'
import type { TabView } from '@/workbench/tabs'

class FakeObserver {
  observe = (): undefined => undefined
  unobserve = (): undefined => undefined
  disconnect = (): undefined => undefined
}
Object.assign(globalThis, { ResizeObserver: FakeObserver })

beforeAll(() => {
  const empty = { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() }
  Range.prototype.getClientRects = () => empty
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

const DOC = [
  '# Guide',
  '',
  'Visit [API](api.md#endpoints) or [Web](https://example.com).',
  '',
  '## Setup',
  '',
  'Plain prose line here.',
  '',
  '```ts',
  'export const ok = true',
  '```',
].join('\n')

let host: MockHost
let mounted: { app: App; root: HTMLElement } | undefined
let removeBlock: (() => void) | undefined
let removeCommands: (() => void) | undefined

beforeEach(async () => {
  removeBlock = blockNativeMenu()
  resetTree()
  resetWorkbench()
  resetDocuments()
  resetHeadingRename()
  clearCommands()
  removeCommands = registerDefaultCommands()
  host = createMockHost({
    files: {
      '/work/guide.md': DOC,
      '/work/api.md': '# API\n\n## Endpoints\n\nReady.\n',
      '/work/readonly.md': '# Locked\n\nBody.\n',
      '/work/main.rs': 'fn main() {}\n',
    },
    roots: ['/work'],
  })
  setHost(host)
  await restoreWorkspace(['/work'])
  await flush()
})

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  removeBlock?.()
  removeCommands?.()
  clearCommands()
  resetHeadingRename()
  resetDocuments()
  resetWorkbench()
  resetTree()
  setHost(undefined)
  document.body.replaceChildren()
})

async function mountEditor(path: string, view: TabView = 'live'): Promise<string> {
  const tabId = await openPath(path)
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(EditorHost, { tabId, active: true, view, rendered: false })
  app.mount(root)
  mounted = { app, root }
  await flush()
  const cmView = followerOfTab(tabId)?.view
  if (cmView) ensureSyntaxTree(cmView.state, cmView.state.doc.length, 5000)
  return tabId
}

async function rightClickAt(tabId: string, pos: number): Promise<MouseEvent> {
  const cmView = followerOfTab(tabId)!.view!
  cmView.posAtCoords = () => pos
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: 40,
    clientY: 40,
  })
  cmView.contentDOM.dispatchEvent(event)
  await flush()
  return event
}

const menu = (): HTMLElement | null => document.body.querySelector('[data-editor-context-menu]')
const menuItem = (name: string): HTMLElement | null =>
  document.body.querySelector(`[data-editor-menu-item="${name}"]`)
const isDisabled = (el: HTMLElement | null): boolean =>
  el !== null && (el.hasAttribute('data-disabled') || el.getAttribute('aria-disabled') === 'true')

describe('themed editor context menu items (ISC-1787, ISC-1788, ISC-1789, ISC-1790)', () => {
  it('shows link actions on local link, copies target, and opens target in adjacent split', async () => {
    const tabId = await mountEditor('/work/guide.md')
    const ev = await rightClickAt(tabId, DOC.indexOf('[API]') + 2)
    expect(ev.defaultPrevented).toBe(true)
    expect(menu()).not.toBeNull()
    expect(menuItem('follow-link')).not.toBeNull()
    expect(menuItem('open-link-split')).not.toBeNull()
    expect(menuItem('copy-link-target')).not.toBeNull()
    expect(menuItem('format')).not.toBeNull()

    menuItem('copy-link-target')!.click()
    await flush()
    expect(host.clipboard.at(-1)).toBe('api.md#endpoints')

    await rightClickAt(tabId, DOC.indexOf('[API]') + 2)
    menuItem('open-link-split')!.click()
    await flush()
    expect(
      panesOf(await import('@/workbench/store').then((m) => m.workbenchLayout.value)),
    ).toHaveLength(2)
  })

  it('hides Open Link in Split for external web links', async () => {
    const tabId = await mountEditor('/work/guide.md')
    await rightClickAt(tabId, DOC.indexOf('[Web]') + 2)
    expect(menuItem('follow-link')).not.toBeNull()
    expect(menuItem('copy-link-target')).not.toBeNull()
    expect(menuItem('open-link-split')).toBeNull()
  })

  it('shows heading items, copies heading link, toggles section fold, and opens Rename Heading dialog', async () => {
    const tabId = await mountEditor('/work/guide.md')
    const setupPos = DOC.indexOf('## Setup') + 3
    await rightClickAt(tabId, setupPos)

    expect(menuItem('copy-heading-link')).not.toBeNull()
    expect(menuItem('copy-heading-relative-link')).not.toBeNull()
    expect(menuItem('rename-heading')).not.toBeNull()
    expect(menuItem('toggle-heading-fold')?.textContent.trim()).toBe('Fold Section')

    menuItem('copy-heading-link')!.click()
    await flush()
    expect(host.clipboard.at(-1)).toBe('[Setup](#setup)')

    await rightClickAt(tabId, setupPos)
    menuItem('toggle-heading-fold')!.click()
    await flush()
    expect(isSectionFoldedAtLine(followerOfTab(tabId)!.state, 5)).toBe(true)

    await rightClickAt(tabId, setupPos)
    expect(menuItem('toggle-heading-fold')?.textContent.trim()).toBe('Unfold Section')
    menuItem('rename-heading')!.click()
    await flush()
    expect(renameHeadingPrompt.value?.heading.slug).toBe('setup')
  })

  it('shows Fold Code Block / Unfold Code Block on a fenced code block', async () => {
    const tabId = await mountEditor('/work/guide.md')
    const fencePos = DOC.indexOf('export const ok = true') + 4
    await rightClickAt(tabId, fencePos)
    expect(menuItem('toggle-code-fold')?.textContent.trim()).toBe('Fold Code Block')

    menuItem('toggle-code-fold')!.click()
    await flush()
    expect(isSectionFoldedAtLine(followerOfTab(tabId)!.state, 9)).toBe(true)

    await rightClickAt(tabId, DOC.indexOf('```ts') + 1)
    expect(menuItem('toggle-code-fold')?.textContent.trim()).toBe('Unfold Code Block')
  })

  it('reflects selection state, live shortcut labels, and restores focus on Escape', async () => {
    setKeybindingOverrides({ [COMMAND_IDS.pastePlain]: 'Alt+Shift+P' })
    const tabId = await mountEditor('/work/guide.md')
    const prosePos = DOC.indexOf('Plain prose') + 2

    // Empty selection -> Cut & Copy disabled; Paste, Paste as Plain Text, Select All enabled.
    await rightClickAt(tabId, prosePos)
    expect(isDisabled(menuItem('cut'))).toBe(true)
    expect(isDisabled(menuItem('copy'))).toBe(true)
    expect(isDisabled(menuItem('paste'))).toBe(false)
    expect(isDisabled(menuItem('paste-plain'))).toBe(false)
    expect(isDisabled(menuItem('select-all'))).toBe(false)
    expect(menuItem('paste-plain')?.textContent).toContain('Alt+Shift+P')
    expect(menuItem('cut')?.textContent).toContain('Ctrl+X')

    // Escape closes menu and restores focus to editor.
    menu()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(menu()).toBeNull()
    expect(followerOfTab(tabId)!.view!.dom.contains(document.activeElement)).toBe(true)

    // Existing selection -> right-click inside preserves selection and enables Cut & Copy.
    const cmView = followerOfTab(tabId)!.view!
    const from = DOC.indexOf('Plain prose')
    const to = from + 11
    cmView.dispatch({ selection: { anchor: from, head: to } })
    await rightClickAt(tabId, from + 3)
    expect(isDisabled(menuItem('cut'))).toBe(false)
    expect(isDisabled(menuItem('copy'))).toBe(false)
    expect(cmView.state.selection.main.from).toBe(from)
    expect(cmView.state.selection.main.to).toBe(to)
  })

  it('shows read-only subset in Reading view and hides Cut, Paste, Rename Heading, and Format (ISC-1789)', async () => {
    const tabId = await mountEditor('/work/guide.md', 'reading')
    const setupPos = DOC.indexOf('## Setup') + 3
    await rightClickAt(tabId, setupPos)

    expect(menuItem('copy-heading-link')).not.toBeNull()
    expect(menuItem('copy-heading-relative-link')).not.toBeNull()
    expect(menuItem('toggle-heading-fold')).not.toBeNull()
    expect(menuItem('copy')).not.toBeNull()
    expect(menuItem('select-all')).not.toBeNull()

    expect(menuItem('cut')).toBeNull()
    expect(menuItem('paste')).toBeNull()
    expect(menuItem('paste-plain')).toBeNull()
    expect(menuItem('rename-heading')).toBeNull()
    expect(menuItem('format')).toBeNull()
  })

  it('hides Format submenu on non-Markdown files and read-only Markdown tabs (ISC-1788)', async () => {
    const rsTab = await mountEditor('/work/main.rs')
    await rightClickAt(rsTab, 2)
    expect(menuItem('select-all')).not.toBeNull()
    expect(menuItem('format')).toBeNull()
    mounted?.app.unmount()
    mounted?.root.remove()
    mounted = undefined

    const realOpen = host.openFile.bind(host)
    host.openFile = async (...args) => ({
      ...(await realOpen(...args)),
      readOnly: 'unsupported-encoding',
    })
    const roTab = await mountEditor('/work/readonly.md')
    await rightClickAt(roTab, 2)
    expect(isDisabled(menuItem('cut'))).toBe(true)
    expect(isDisabled(menuItem('paste'))).toBe(true)
    expect(isDisabled(menuItem('paste-plain'))).toBe(true)
    expect(menuItem('rename-heading')).toBeNull()
    expect(menuItem('format')).toBeNull()
  })
})
