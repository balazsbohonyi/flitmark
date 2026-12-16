// @vitest-environment jsdom
/**
 * The Licenses dialog (P9.3-T61, ISC-1389 to ISC-1391): a two-column table of the rows of
 * `licenses.csv`, in file order, drawn for the rows in view only, with no cell borders, and a
 * name and a license that ask the host to open their address.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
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
  Object.defineProperty(element, 'scrollTop', { value: top, configurable: true })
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
