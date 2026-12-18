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
  it('blend the surface, editor, minimap and image footer half way toward the tab strip color', () => {
    const { selector, body } = ruleFor('.cm-editor')
    const parts = selector.split(',').map((one) => one.trim())
    expect(parts).toContain(INACTIVE)
    expect(parts).toContain(`${INACTIVE} .cm-editor`)
    expect(parts).toContain(`${INACTIVE} .cm-md-minimap`)
    expect(parts).toContain(`${INACTIVE} [data-image-info]`)
    expect(body).toContain(
      'background-color: color-mix(in srgb, var(--background) 50%, var(--tabstrip))',
    )
  })

  it('blend the gutter from its own token, and above the editor theme in specificity', () => {
    const { selector, body } = ruleFor('.cm-gutters')
    expect(selector).toBe(`${INACTIVE} .cm-editor .cm-gutters`)
    expect(body).toContain('color-mix(in srgb, var(--gutter) 50%, var(--tabstrip))')
  })

  it('blend the selected tab from the active-tab token', () => {
    const { selector, body } = ruleFor("[role='tab']")
    expect(selector).toBe(`${INACTIVE} [role='tab'][aria-selected='true']`)
    expect(body).toContain('color-mix(in srgb, var(--tab-active) 50%, var(--tabstrip))')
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

/** The declaration block of the rule whose whole selector is `selector`. */
function bodyOf(selector: string): string {
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((match[1] ?? '').trim() === selector) return match[2] ?? ''
  }
  throw new Error(`no rule for ${selector}`)
}

describe('surfaces tuned against the page keep their step from it (ISC-1447)', () => {
  const STEPPED: readonly [string, string, string][] = [
    ['.cm-md-sticky', 'background-color', 'sticky-background'],
    ['.cm-md-code', 'background-color', 'syntax-code-background'],
    ['.cm-md-table th', 'background-color', 'muted'],
    ['.cm-md-box', '--box-background', 'syntax-code-background'],
    ['.cm-md-mermaid-block > .cm-md-diagram-frame', '--pele-bg', 'background'],
  ]

  it.each(STEPPED)(
    '%s blends its own token half way toward the tab strip color',
    (part, property, token) => {
      const body = bodyOf(`${INACTIVE} ${part}`)
      expect(body).toContain(
        `${property}: color-mix(in srgb, var(--${token}) 50%, var(--tabstrip))`,
      )
      expect(THEME_TOKEN_NAMES.has(token)).toBe(true)
    },
  )

  it('overrides only properties the editor already defines, so no new custom property exists', () => {
    const declared = [...css.matchAll(/(^|[;{\s])(--[\w-]+)\s*:/g)].map((one) => one[2])
    expect([...new Set(declared)].sort()).toEqual(['--box-background', '--pele-bg'])
  })
})

describe('the buttons of a pane that is not focused are quiet (ISC-1451)', () => {
  it('dims the tab strip actions of an unfocused pane, until the pointer is over them', () => {
    expect(bodyOf(`${INACTIVE} [data-tab-actions]`)).toMatch(/opacity:\s*0\.6\s*;/)
    expect(bodyOf(`${INACTIVE} [data-tab-actions]:hover`)).toMatch(/opacity:\s*1\s*;/)
  })

  it('never dims the focused pane', () => {
    expect(css).not.toContain("[data-active='true']")
  })
})

describe('the selected tab of the focused pane is lit from behind (ISC-1452, ISC-1453)', () => {
  const LIT = "[role='tab'][aria-selected='true'][data-pane-focused='true']::after"

  it('hangs on the selected tab of the focused pane only', () => {
    expect(css).toContain(LIT)
    expect(css).not.toMatch(/data-pane-focused='false'/)
  })

  it('draws a 1px ring that follows the tab corners and takes no room', () => {
    const body = bodyOf(LIT)
    expect(body).toMatch(/position:\s*absolute/)
    expect(body).toMatch(/inset:\s*0\s*;/)
    expect(body).toMatch(/padding:\s*1px\s*;/)
    expect(body).toMatch(/border-radius:\s*inherit/)
    expect(body).toMatch(/pointer-events:\s*none/)
    expect(body).toMatch(/mask-composite:\s*exclude/)
  })

  it('is the primary color, solid at the top and gone within a few pixels down the sides', () => {
    const body = bodyOf(LIT)
    const gradient =
      /linear-gradient\(to bottom,\s*var\(--primary\),\s*transparent\s+(\d+)px\)/.exec(body)
    expect(gradient).not.toBeNull()
    expect(Number(gradient?.[1])).toBeLessThanOrEqual(16)
    expect(body).not.toMatch(/(^|[;\s])--[\w-]+\s*:/)
    expect(THEME_TOKEN_NAMES.has('primary')).toBe(true)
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
      expect(section?.querySelector('[data-tab-actions]'), id).not.toBeNull()
      expect(
        section
          ?.querySelector("[role='tab'][aria-selected='true']")
          ?.getAttribute('data-pane-focused'),
        id,
      ).toBe(flag(id) === 'true' ? 'true' : 'false')
      expect(section?.querySelector("[role='tab'][aria-selected='true']"), id).not.toBeNull()
      expect(section?.querySelector('.cm-editor'), id).not.toBeNull()
    }
  })
})
