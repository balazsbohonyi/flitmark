// @vitest-environment jsdom
/**
 * An unfocused pane fades toward the tab strip color (P9.3-T77, ISC-1447, ISC-1448). jsdom does not
 * run the cascade for these rules against CodeMirror's own styles, so this reads the rules and
 * checks the markup they hang on through the real workbench; the real window is the check that the
 * rules win (ISC-1449).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { openPath, resetDocuments } from '@/documents/store'
import { THEME_TOKEN_NAMES } from '@/lib/themeTokens'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { panesOf } from '@/workbench/splitTree'
import { focusPane, resetWorkbench, splitActivePane, workbenchLayout } from '@/workbench/store'
import WorkbenchView from '@/workbench/WorkbenchView.vue'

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

afterAll(() => {
  document.body.replaceChildren()
})

const root = resolve(import.meta.dirname, '../..')
const css = readFileSync(resolve(root, 'src/styles/panes.css'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

/** The declaration block of the rule whose selector list contains `part`. */
function ruleFor(part: string): { selector: string; body: string } {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (match[1] ?? '').trim()
    if (selector.includes(part) && (match[2] ?? '').includes('color-mix')) {
      return { selector, body: match[2] ?? '' }
    }
  }
  throw new Error(`no color-mix rule for ${part}`)
}

const INACTIVE = "[data-pane-id][data-active='false']"

describe('the rules for a pane that is not focused (ISC-1447)', () => {
  it('blend the surface, editor, minimap and image footer 25 percent toward the tab strip color', () => {
    const { selector, body } = ruleFor('.cm-editor')
    const parts = selector.split(',').map((one) => one.trim())
    expect(parts).toContain(INACTIVE)
    expect(parts).toContain(`${INACTIVE} .cm-editor`)
    expect(parts).toContain(`${INACTIVE} .cm-md-minimap`)
    expect(parts).toContain(`${INACTIVE} [data-image-info]`)
    expect(body).toContain(
      'background-color: color-mix(in srgb, var(--background) 75%, var(--tabstrip))',
    )
  })

  it('blend the gutter from its own token, and above the editor theme in specificity', () => {
    const { selector, body } = ruleFor('.cm-gutters')
    expect(selector).toBe(`${INACTIVE} .cm-editor .cm-gutters`)
    expect(body).toContain('color-mix(in srgb, var(--gutter) 75%, var(--tabstrip))')
  })

  it('blend the selected tab from the active-tab token', () => {
    const { selector, body } = ruleFor("[role='tab']")
    expect(selector).toBe(`${INACTIVE} [role='tab'][aria-selected='true']`)
    expect(body).toContain('color-mix(in srgb, var(--tab-active) 75%, var(--tabstrip))')
  })

  it('introduce no custom property, and use only tokens every theme already sets', () => {
    const rules = [ruleFor('.cm-editor'), ruleFor('.cm-gutters'), ruleFor("[role='tab']")]
    for (const { body } of rules) {
      expect(body).not.toMatch(/(^|[;{\s])--[\w-]+\s*:/)
      for (const [, name] of body.matchAll(/var\(--([\w-]+)\)/g)) {
        expect(THEME_TOKEN_NAMES.has(name ?? ''), name).toBe(true)
      }
    }
  })

  it('touch no text color and never the focused pane', () => {
    for (const { selector, body } of [
      ruleFor('.cm-editor'),
      ruleFor('.cm-gutters'),
      ruleFor("[role='tab']"),
    ]) {
      expect(selector).not.toContain("[data-active='true']")
      expect(body).not.toMatch(/(^|[;\s])color\s*:/)
      expect(body).not.toContain('opacity')
    }
    expect(css).not.toMatch(/data-active='false'\][^{]*\{[^}]*(?<![-\w])color\s*:/)
  })
})

describe('the markup the rules hang on (ISC-1447, ISC-1448)', () => {
  let app: App | null = null

  async function flush(): Promise<void> {
    for (let round = 0; round < 6; round++) {
      await new Promise((resolveTimer) => setTimeout(resolveTimer, 0))
      await nextTick()
    }
  }

  beforeEach(async () => {
    setHost(createMockHost({ files: { 'C:/n/a.md': '# A\n' } }))
    const mount = document.createElement('div')
    document.body.append(mount)
    app = createApp({ render: () => h(TooltipProvider, null, { default: () => h(WorkbenchView) }) })
    app.mount(mount)
    await openPath('C:/n/a.md')
    await flush()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    document.body.replaceChildren()
    resetWorkbench()
    resetDocuments()
    vi.restoreAllMocks()
  })

  const flag = (id: string): string | null =>
    document.querySelector(`[data-pane-id="${id}"]`)?.getAttribute('data-active') ?? null

  it('marks a lone pane active, so nothing in it is faded', () => {
    const [only] = panesOf(workbenchLayout.value)
    expect(flag(only?.id ?? '')).toBe('true')
    expect(document.querySelector("[data-active='false']")).toBeNull()
  })

  it('moves the fade with the focus, and the selected tab sits inside the pane that carries it', async () => {
    splitActivePane('row')
    await flush()
    const ids = panesOf(workbenchLayout.value).map((pane) => pane.id)
    expect(ids).toHaveLength(2)
    const [first = '', second = ''] = ids
    const focused = ids.filter((id) => flag(id) === 'true')
    expect(focused).toHaveLength(1)

    const other = focused[0] === first ? second : first
    focusPane(other, 'now')
    await flush()
    expect(flag(other)).toBe('true')
    expect(flag(focused[0] ?? '')).toBe('false')

    for (const id of ids) {
      const section = document.querySelector(`[data-pane-id="${id}"]`)
      expect(section?.querySelector("[role='tab'][aria-selected='true']"), id).not.toBeNull()
      expect(section?.querySelector('.cm-editor'), id).not.toBeNull()
    }
  })
})
