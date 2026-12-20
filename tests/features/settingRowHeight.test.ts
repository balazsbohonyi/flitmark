// @vitest-environment jsdom
/**
 * ISC-1331, ISC-1333: a row that shows its reset icon is as tall as the same row without it. The
 * icon is 24px on a 20px label line, so it takes 4px back with a negative vertical margin and keeps
 * its 24px target. jsdom has no layout, so the classes are pinned here; the heights themselves were
 * read in a real browser before and after (ISA, Verification).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import SettingRow from '@/features/settings/SettingRow.vue'

let app: App | null = null
let host: HTMLElement | null = null

afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
  host = null
})

type Layout = 'grid' | 'stacked' | 'inline'

async function mountRow(layout: Layout, modified: boolean): Promise<HTMLElement> {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({
    render: () =>
      h(TooltipProvider, null, () =>
        h(
          SettingRow,
          {
            settingKey: 'editor.wordWrap',
            label: 'Word wrap',
            description: 'Wrap long lines.',
            modified,
            error: null,
            locked: null,
            stacked: layout === 'stacked',
            inline: layout === 'inline',
          },
          { default: () => h('button', 'control') },
        ),
      ),
  })
  app.mount(host)
  await nextTick()
  const row = host.querySelector<HTMLElement>('[data-setting-row]')
  if (row === null) throw new Error('no row')
  return row
}

describe('the reset icon of a setting row (ISC-1331)', () => {
  for (const layout of ['grid', 'stacked', 'inline'] as const) {
    it(`takes back the 4px it is taller than the label line, in a ${layout} row`, async () => {
      const row = await mountRow(layout, true)
      const reset = row.querySelector('[data-setting-reset]')
      expect(reset).not.toBeNull()
      expect(reset?.classList.contains('size-6')).toBe(true)
      expect(reset?.classList.contains('-my-0.5')).toBe(true)
    })

    it(`leaves the label line the same with and without the marks, in a ${layout} row`, async () => {
      const lineOf = (row: HTMLElement): string | undefined =>
        [...row.querySelectorAll('span')].find((s) => s.textContent === 'Word wrap')?.parentElement
          ?.className
      const changed = lineOf(await mountRow(layout, true))
      app?.unmount()
      host?.remove()
      const plain = lineOf(await mountRow(layout, false))
      expect(changed).toBe('flex items-center gap-2')
      expect(plain).toBe(changed)
    })
  }
})
