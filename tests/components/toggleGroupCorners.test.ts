// @vitest-environment jsdom
/**
 * Joined toggle groups (Comfort/Compact, Hex/RGB/HSL/OKLCH) round their two outer corners like a
 * Button of the same size (ISC-1287). The generated item asked for those corners with
 * `group-data-horizontal`, an attribute Reka never sets, so they were square (0px) next to a
 * Button's 3.2px.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import ChoiceGroup from '@/components/ChoiceGroup.vue'
import { buttonVariants } from '@/components/ui/button'

const OPTIONS = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
] as const

let mounted: { app: App; root: HTMLElement } | undefined

async function draw(props: { size?: 'default' | 'sm'; wrap?: boolean }): Promise<HTMLElement[]> {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(ChoiceGroup, {
        options: OPTIONS,
        label: 'Pick',
        itemAttr: 'data-pick',
        modelValue: 'a',
        ...props,
      }),
  })
  app.mount(root)
  mounted = { app, root }
  await nextTick()
  return [...root.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"]')]
}

afterEach(() => {
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
})

/** The radius a Button of this size has: the `rounded-…` class of its variants, as a CSS value. */
function buttonRadius(size: 'default' | 'sm'): string {
  const rounded = buttonVariants({ size })
    .split(/\s+/)
    .filter((name) => name.startsWith('rounded-') && !name.includes(':'))
    .pop()
  if (rounded === undefined) throw new Error('no radius class on the Button')
  const arbitrary = /^rounded-\[(.+)\]$/.exec(rounded)?.[1]
  return arbitrary ?? `var(--radius-${rounded.replace(/^rounded-/, '')})`
}

const clean = (value: string): string => value.replace(/\s+/g, '')

describe('ISC-1287: the outer corners of a joined toggle group', () => {
  it.each(['sm', 'default'] as const)(
    'ask for a Button’s radius on the first and last item of a %s group, and none on the middle',
    async (size) => {
      const items = await draw({ size })
      expect(items).toHaveLength(3)
      for (const item of items) {
        expect(clean(item.style.getPropertyValue('--item-radius'))).toBe(clean(buttonRadius(size)))
        expect(item.className).toContain('group-data-[spacing=0]/toggle-group:rounded-none')
        expect(item.className).toContain(
          'group-data-[spacing=0]/toggle-group:first:rounded-l-(--item-radius)',
        )
        expect(item.className).toContain(
          'group-data-[spacing=0]/toggle-group:last:rounded-r-(--item-radius)',
        )
        // The old corner classes keyed on an attribute that is never there.
        expect(item.className).not.toMatch(
          /group-data-(?:horizontal|vertical)\S*:(?:first|last):rounded/,
        )
      }
    },
  )

  it('keep the radius of a Button of the same size on every item of a wrapped group, which stands apart', async () => {
    const items = await draw({ size: 'sm', wrap: true })
    for (const item of items) {
      expect(item.getAttribute('data-spacing')).toBe('1')
      expect(item.className).toContain(buttonRadius('sm'))
    }
  })
})
