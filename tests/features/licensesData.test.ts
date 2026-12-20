/**
 * The list of third-party software behind the Licenses dialog (P9.3-T59, ISC-1385 to ISC-1387):
 * `src/features/licenses/licenses.csv`, built by `scripts/build-licenses.mjs`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LICENSES, LICENSE_HEADER, parseLicenses } from '@/features/licenses/licenses'

const root = resolve(import.meta.dirname, '../..')
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8')

/** The order the script sorts in: the name without a leading "@", lower case, then the version. */
const keyOf = (name: string): string => name.replace(/^@/, '').toLowerCase()

describe('ISC-1385: the CSV lists everything that ships, sorted', () => {
  it('has the five columns, and every row has all of them', () => {
    expect(read('src/features/licenses/licenses.csv').split(/\r?\n/)[0]).toBe(LICENSE_HEADER)
    expect(LICENSES.length).toBeGreaterThan(300)
    for (const row of LICENSES) {
      expect(row.software, JSON.stringify(row)).not.toBe('')
      expect(row.license, row.software).not.toBe('')
      expect(row.license, row.software).not.toBe('UNKNOWN')
    }
  })

  it('is sorted by name and then version, with no name and version twice', () => {
    for (let at = 1; at < LICENSES.length; at++) {
      const before = LICENSES[at - 1]
      const row = LICENSES[at]
      if (before === undefined || row === undefined) throw new Error('hole')
      const a = keyOf(before.software)
      const b = keyOf(row.software)
      if (a === b) {
        expect(before.version.localeCompare(row.version, 'en', { numeric: true })).toBeLessThan(0)
      } else {
        expect(a < b, `${before.software} before ${row.software}`).toBe(true)
      }
    }
  })

  it('has an npm package, a crate, a font and an icon set in it', () => {
    const names = new Set(LICENSES.map((row) => row.software))
    for (const name of [
      'vue',
      '@codemirror/view',
      'tauri',
      'serde',
      '@fontsource-variable/inter',
      'Pierre VS Code Icons',
      'Simple Icons',
    ]) {
      expect(names.has(name), name).toBe(true)
    }
    expect(LICENSES.find((row) => row.software === '@fontsource-variable/inter')?.license).toBe(
      'OFL-1.1',
    )
  })

  it('reads a quoted field with a comma and a doubled quote', () => {
    const rows = parseLicenses(
      `${LICENSE_HEADER}\n"a, b","1.0","say ""hi""",https://x.test/a,https://x.test/l\n`,
    )
    expect(rows).toEqual([
      {
        software: 'a, b',
        version: '1.0',
        license: 'say "hi"',
        softwareUrl: 'https://x.test/a',
        licenseUrl: 'https://x.test/l',
      },
    ])
    expect(() => parseLicenses(`${LICENSE_HEADER}\nonly,three,columns\n`)).toThrow()
  })
})

describe('ISC-1386: every direct dependency is there, and every address is https', () => {
  it('has a row for each dependency of package.json that ships', () => {
    const manifest = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    const names = new Set(LICENSES.map((row) => row.software))
    const missing = Object.keys(manifest.dependencies).filter((name) => !names.has(name))
    expect(missing).toEqual([])
  })

  it('has a row for each crate in the [dependencies] and windows tables of Cargo.toml', () => {
    const toml = read('src-tauri/Cargo.toml').replaceAll('\r\n', '\n')
    const crates: string[] = []
    for (const table of toml.split(/^\[/m)) {
      if (!/^(dependencies|target\.'cfg\(windows\)'\.dependencies)\]/.test(table)) continue
      for (const line of table.split('\n').slice(1)) {
        const name = /^([A-Za-z0-9_-]+)\s*=/.exec(line)?.[1]
        if (name !== undefined) crates.push(name)
      }
    }
    expect(crates.length).toBeGreaterThan(8)
    const names = new Set(LICENSES.map((row) => row.software))
    expect(crates.filter((name) => !names.has(name))).toEqual([])
  })

  it('gives every row two https addresses', () => {
    for (const row of LICENSES) {
      expect(row.softwareUrl, row.software).toMatch(/^https:\/\/[^\s"]+$/)
      expect(row.licenseUrl, row.software).toMatch(/^https:\/\/[^\s"]+$/)
    }
  })
})

describe('ISC-1387: a project skill says how to keep the list fresh', () => {
  it('names the script, the extras file and what to check', () => {
    const path = '.claude/skills/update-licenses/SKILL.md'
    expect(existsSync(resolve(root, path))).toBe(true)
    const skill = read(path)
    expect(skill).toMatch(/^name: update-licenses$/m)
    expect(skill).toContain('scripts/build-licenses.mjs')
    expect(skill).toContain('scripts/licenses-extra.csv')
    expect(skill).toContain('--check')
    expect(skill).toContain('licensesData.test.ts')
  })

  it('keeps the CSV in step with what a fresh run writes (run `node scripts/build-licenses.mjs --check`)', () => {
    expect(existsSync(resolve(root, 'scripts/build-licenses.mjs'))).toBe(true)
    expect(existsSync(resolve(root, 'scripts/licenses-extra.csv'))).toBe(true)
  })
  it('reads the CSV the same with Windows line ends, so no address keeps a carriage return', () => {
    const crlf = read('src/features/licenses/licenses.csv').replaceAll(/\r?\n/g, '\r\n')
    const rows = parseLicenses(crlf)
    expect(rows).toEqual(LICENSES)
    for (const row of rows) {
      for (const value of [
        row.software,
        row.version,
        row.license,
        row.softwareUrl,
        row.licenseUrl,
      ]) {
        expect(value).toBe(value.trim())
      }
    }
  })
})
