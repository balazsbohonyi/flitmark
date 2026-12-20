/**
 * The mock host's `openLicenseLink` (P9.3-T60, ISC-1388). The Rust command is stricter: it also
 * needs the address in the built-in list (`cargo test licenses`); the mock refuses non-`https` text.
 */
import { describe, expect, it } from 'vitest'
import { createMockHost } from '@/platform/mock'

describe('ISC-1388: the host opens a license address by one call', () => {
  it('keeps an https address and refuses other text with not-allowed', async () => {
    const host = createMockHost({ files: {}, roots: [] })
    await host.openLicenseLink('https://spdx.org/licenses/MIT.html')
    expect(host.licenseLinksOpened).toEqual(['https://spdx.org/licenses/MIT.html'])
    for (const text of ['', 'file:///C:/Windows/notepad.exe', 'http://spdx.org/']) {
      await expect(host.openLicenseLink(text)).rejects.toMatchObject({ kind: 'not-allowed' })
    }
    expect(host.licenseLinksOpened).toHaveLength(1)
  })
})
