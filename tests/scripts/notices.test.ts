/**
 * The notices both downloads ship (ISC-1535): `THIRD-PARTY-NOTICES.txt`, written by
 * `scripts/build-notices.mjs` from the installed packages and crates.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { LICENSES, LICENSE_HEADER } from '@/features/licenses/licenses'

const root = resolve(import.meta.dirname, '../..')
const script = join(root, 'scripts/build-notices.mjs')
const temp = mkdtempSync(join(tmpdir(), 'flitmark-notices-'))
afterAll(() => {
  rmSync(temp, { recursive: true, force: true })
})

const run = (...args: string[]) => {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' })
  return { status: result.status, out: `${result.stdout}${result.stderr}` }
}

/** A run with one row of its own in place of the real list. */
function runWith(row: string) {
  const file = join(temp, 'rows.csv')
  writeFileSync(file, `${LICENSE_HEADER}\n${row}\n`)
  return run('--check', '--rows', file)
}

const notices = readFileSync(join(root, 'THIRD-PARTY-NOTICES.txt'), 'utf8').replaceAll('\r\n', '\n')

describe('THIRD-PARTY-NOTICES.txt (ISC-1535)', () => {
  it('is what a run of the script writes', { timeout: 60_000 }, () => {
    expect(run('--check')).toMatchObject({ status: 0 })
  })

  it('has every row of the list, each with at least one text that is there', () => {
    const texts = new Map(
      [...notices.matchAll(/\n={80}\n\[(\d+)\]\n={80}\n\n([\s\S]*?)(?=\n\n={80}\n\[|\n$)/g)].map(
        (match) => [match[1], match[2] ?? ''] as const,
      ),
    )
    const without = LICENSES.filter((row) => {
      const title = `${row.software} ${row.version}`.trim()
      const start = `\n${title} | ${row.license} | `
      const at = notices.indexOf(start)
      if (at === -1) return true
      const line = notices.slice(at + start.length, notices.indexOf('\n', at + 1))
      const numbers = [...line.matchAll(/\[(\d+)\]/g)].map((match) => match[1])
      // Some packages also ship a one-line file that only points at their full texts.
      const lengths = numbers.map((n) => texts.get(n)?.length ?? 0)
      return lengths.includes(0) || !lengths.some((length) => length > 100)
    })
    expect(without.map((row) => row.software)).toEqual([])
  })

  it('stops and names a package whose text it does not have', { timeout: 60_000 }, () => {
    const result = runWith('no-such-package,1.0.0,MIT,https://example.com,https://example.com')
    expect(result.status).toBe(1)
    expect(result.out).toContain('no-such-package 1.0.0: no text of MIT')
  })

  it('stops when the text found is not the license of the row', { timeout: 60_000 }, () => {
    const vue = LICENSES.find((row) => row.software === 'vue')
    const result = runWith(`vue,${vue?.version ?? ''},MIT AND MPL-2.0,https://a.b,https://a.b`)
    expect(result.status).toBe(1)
    expect(result.out).toContain('no text of MPL-2.0')
  })
})
