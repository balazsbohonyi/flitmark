// @vitest-environment jsdom
/**
 * The Licenses dialog (P9.3-T61, ISC-1389 to ISC-1391): a two-column table of the rows of
 * `licenses.csv`, in file order, drawn for the rows in view only, with no cell borders, and a
 * name and a license that ask the host to open their address.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { focusRingClasses } from '../helpers/focusRings'
import { tooltipApp } from '../helpers/tooltips'
import LicensesDialog from '@/features/licenses/LicensesDialog.vue'
import { LICENSES, type LicenseRow } from '@/features/licenses/licenses'
import { closeLicenses, licensesOpen, openLicenses } from '@/features/licenses/state'
import { setHost } from '@/platform'
import { createMockHost, type MockHost } from '@/platform/mock'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 6; round++) {
    await settle()
    await nextTick()
  }
}

let host: MockHost
let mounted: { app: App; root: HTMLElement } | undefined

function mount(rows?: readonly LicenseRow[]): void {
  const root = document.createElement('div')
  document.body.append(root)
  const app = tooltipApp(LicensesDialog, rows === undefined ? {} : { rows })
  app.mount(root)
  mounted = { app, root }
}

beforeEach(() => {
  host = createMockHost({ files: {}, roots: [] })
  setHost(host)
  licensesOpen.value = false
})

afterEach(() => {
  licensesOpen.value = false
  mounted?.app.unmount()
  mounted?.root.remove()
  mounted = undefined
  document.body.replaceChildren()
})

const dialog = (): HTMLElement | null => document.body.querySelector('[data-licenses-dialog]')
const list = (): HTMLElement | null => document.body.querySelector('[data-licenses-list]')
const rowEls = (): HTMLElement[] => [
  ...document.body.querySelectorAll<HTMLElement>('[data-licenses-row]'),
]
const softwareOf = (row: HTMLElement): string =>
  row.querySelector('[data-licenses-software]')?.textContent.trim() ?? ''

function many(count: number): LicenseRow[] {
  return Array.from({ length: count }, (_, at) => ({
    software: `pkg-${String(at).padStart(4, '0')}`,
    version: `1.${String(at)}.0`,
    license: at % 2 === 0 ? 'MIT' : 'Apache-2.0',
    softwareUrl: `https://example.test/${String(at)}`,
    licenseUrl: `https://spdx.org/licenses/${at % 2 === 0 ? 'MIT' : 'Apache-2.0'}.html`,
  }))
}

/** jsdom has no layout; this gives the list element a scroll position the test controls. */
function scrollTo(element: HTMLElement, top: number): void {
  Object.defineProperty(element, 'scrollTop', { value: top, configurable: true, writable: true })
  element.dispatchEvent(new Event('scroll'))
}

describe('ISC-1389: the table', () => {
  it('is closed until asked, and has the headers Software and License', async () => {
    mount()
    await flush()
    expect(dialog()).toBeNull()
    openLicenses()
    await flush()
    expect(dialog()).not.toBeNull()
    const heads = [...document.body.querySelectorAll('[role="columnheader"]')].map((el) =>
      el.textContent.trim(),
    )
    expect(heads).toEqual(['Software', 'License'])
  })

  it('lists the rows in the order of the file, name then version, license in the second column', async () => {
    mount()
    openLicenses()
    await flush()
    const rows = rowEls()
    expect(rows.length).toBeGreaterThan(5)
    rows.forEach((row, at) => {
      const expected = LICENSES[at]
      expect(softwareOf(row)).toBe(expected?.software)
      expect(row.querySelector('[data-licenses-license]')?.textContent.trim()).toBe(
        expected?.license,
      )
      const cells = row.querySelectorAll('[role="cell"]')
      expect(cells).toHaveLength(2)
      if (expected?.version !== '' && expected !== undefined) {
        expect(cells[0]?.textContent).toContain(expected.version)
      }
    })
  })

  it('draws no border on the table, a row or a cell', async () => {
    mount()
    openLicenses()
    await flush()
    const parts = [
      ...document.body.querySelectorAll('[role="table"], [role="table"] [role]'),
    ] as HTMLElement[]
    expect(parts.length).toBeGreaterThan(10)
    for (const part of parts) {
      const classes = part.className.split(/\s+/)
      expect(
        classes.filter((name) => /(^|:)(border|divide)(-|$)/.test(name)),
        part.outerHTML,
      ).toEqual([])
    }
  })
})

describe('ISC-1400: no focus ring', () => {
  it('no field, link, list or button in the dialog draws one, also while a filter is typed', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    await typeFilter('pkg')
    expect(focusRingClasses(dialog()!)).toEqual([])
    // The checker sees a ring when there is one.
    const probe = document.createElement('div')
    probe.innerHTML = '<input class="focus-visible:ring-3 focus-visible:border-ring">'
    expect(focusRingClasses(probe)).toEqual(['focus-visible:ring-3', 'focus-visible:border-ring'])
  })
})

describe('ISC-1390: only the rows in view exist', () => {
  it('draws under 60 rows of 700, and the last software after scrolling to the end', async () => {
    const rows = many(700)
    mount(rows)
    openLicenses()
    await flush()
    expect(rowEls().length).toBeLessThan(60)
    expect(rowEls().length).toBeGreaterThan(5)
    expect(softwareOf(rowEls()[0]!)).toBe('pkg-0000')
    const element = list()!
    scrollTo(element, 700 * 28)
    await flush()
    expect(rowEls().length).toBeLessThan(60)
    expect(rowEls().map(softwareOf)).toContain('pkg-0699')
    expect(rowEls().map(softwareOf)).not.toContain('pkg-0000')
  })

  it('the real list also draws under 60 rows', async () => {
    expect(LICENSES.length).toBeGreaterThan(300)
    mount()
    openLicenses()
    await flush()
    expect(rowEls().length).toBeLessThan(60)
  })

  it('starts at the top again when it is opened the next time', async () => {
    mount(many(700))
    openLicenses()
    await flush()
    scrollTo(list()!, 500 * 28)
    await flush()
    closeLicenses()
    await flush()
    openLicenses()
    await flush()
    expect(rowEls().map(softwareOf)).toContain('pkg-0000')
  })
})

const filterEl = (): HTMLInputElement | null =>
  document.body.querySelector<HTMLInputElement>('[data-licenses-filter]')

async function typeFilter(value: string): Promise<void> {
  const field = filterEl()!
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await flush()
}

describe('ISC-1398: the Filter field', () => {
  it('sits above the table, has the focus when the dialog opens, and the list is complete while empty', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    const field = filterEl()
    expect(field).not.toBeNull()
    expect(field?.getAttribute('placeholder')).toBe('Filter')
    const table = dialog()?.querySelector('[role="table"]')
    expect(field!.compareDocumentPosition(table!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.activeElement).toBe(field)
    expect(table?.getAttribute('aria-rowcount')).toBe('41')
  })

  it('keeps rows whose name, version or license has every typed word, in any case, in order', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    await typeFilter('PKG-001')
    expect(rowEls().map(softwareOf)).toEqual(
      Array.from({ length: 10 }, (_, at) => `pkg-001${String(at)}`),
    )
    await typeFilter('apache 1.3')
    // Every word must be somewhere in the row: "1.3" is in 1.3.0 and in 1.31.0, not in 1.13.0.
    expect(rowEls().map(softwareOf)).toEqual([
      'pkg-0003',
      'pkg-0031',
      'pkg-0033',
      'pkg-0035',
      'pkg-0037',
      'pkg-0039',
    ])
    expect(dialog()?.querySelector('[role="table"]')?.getAttribute('aria-rowcount')).toBe('7')
  })

  it('says so when nothing matches, and the clear button brings every row back', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    await typeFilter('zzz')
    expect(rowEls()).toHaveLength(0)
    expect(dialog()?.querySelector('[data-licenses-empty]')?.textContent).toContain('zzz')
    document.body.querySelector<HTMLElement>('[data-licenses-filter-clear]')?.click()
    await flush()
    expect(filterEl()?.value).toBe('')
    expect(rowEls().length).toBeGreaterThan(5)
    expect(dialog()?.querySelector('[data-licenses-empty]')).toBeNull()
  })

  it('a name found by the filter opens its own address', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    await typeFilter('pkg-0025')
    rowEls()[0]!.querySelector<HTMLElement>('[data-licenses-software]')?.click()
    await flush()
    expect(host.licenseLinksOpened).toEqual(['https://example.test/25'])
  })

  it('a filtered list starts at the top, and the dialog opens unfiltered the next time', async () => {
    mount(many(700))
    openLicenses()
    await flush()
    scrollTo(list()!, 500 * 28)
    await flush()
    await typeFilter('pkg-06')
    expect(rowEls().map(softwareOf)[0]).toBe('pkg-0600')
    await closeAndReopen()
    expect(filterEl()?.value).toBe('')
    expect(rowEls().map(softwareOf)[0]).toBe('pkg-0000')
  })

  it('the filter finds a real entry of the real list', async () => {
    mount()
    openLicenses()
    await flush()
    await typeFilter('zmij')
    expect(rowEls().map(softwareOf)).toContain('zmij')
    expect(rowEls().length).toBeLessThan(5)
  })
})

async function closeAndReopen(): Promise<void> {
  closeLicenses()
  await flush()
  openLicenses()
  await flush()
}

describe('ISC-1399: the Close button', () => {
  it('is at the bottom right, below the table, and closes the dialog', async () => {
    mount(many(10))
    openLicenses()
    await flush()
    const button = dialog()?.querySelector<HTMLElement>('[data-licenses-close]')
    expect(button?.textContent.trim()).toBe('Close')
    const footer = button?.closest('[data-slot="dialog-footer"]')
    expect(footer?.className).toMatch(/sm:justify-end/)
    expect(
      dialog()!.querySelector('[role="table"]')!.compareDocumentPosition(button!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // One Close: the corner X is gone, so a screen reader finds a single button of that name.
    expect(
      dialog()?.querySelector('[data-slot="dialog-close"]:not([data-licenses-close])'),
    ).toBeNull()
    button?.click()
    await flush()
    expect(licensesOpen.value).toBe(false)
    expect(dialog()).toBeNull()
  })
})

describe('ISC-1391: names and licenses are links through the host', () => {
  it('a click on a name asks the host once with its software address', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    const second = rowEls()[2]!
    second.querySelector<HTMLElement>('[data-licenses-software]')?.click()
    await flush()
    expect(host.licenseLinksOpened).toEqual(['https://example.test/2'])
  })

  it('a click on a license asks the host once with its license address', async () => {
    mount(many(40))
    openLicenses()
    await flush()
    const third = rowEls()[3]!
    third.querySelector<HTMLElement>('[data-licenses-license]')?.click()
    await flush()
    expect(host.licenseLinksOpened).toEqual(['https://spdx.org/licenses/Apache-2.0.html'])
  })

  it('the names are buttons with no address of their own, so nothing navigates', async () => {
    mount(many(10))
    openLicenses()
    await flush()
    expect(document.body.querySelectorAll('a')).toHaveLength(0)
    for (const link of document.body.querySelectorAll(
      '[data-licenses-software], [data-licenses-license]',
    )) {
      expect(link.tagName).toBe('BUTTON')
      expect(link.getAttribute('href')).toBeNull()
    }
  })

  it('Escape closes the dialog', async () => {
    mount(many(10))
    openLicenses()
    await flush()
    expect(licensesOpen.value).toBe(true)
    dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await flush()
    expect(licensesOpen.value).toBe(false)
    expect(dialog()).toBeNull()
  })
})
