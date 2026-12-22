import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const FILE = resolve(import.meta.dirname, '..', '..', '.github', 'workflows', 'ci.yml')
const ci = readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n')
const jobs = ci.slice(ci.indexOf('\njobs:\n'))
const list = (text: string | undefined) => (text ?? '').split(',').map((item) => item.trim())

describe('the CI workflow', () => {
  it('has a last job that waits for every other job', () => {
    const names = [...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1])
    expect(names).toContain('ci-ok')
    const needs = list(/^ {4}needs: \[(.*)\]$/m.exec(jobs)?.[1])
    expect(needs.sort()).toEqual(names.filter((name) => name !== 'ci-ok').sort())
  })

  it('runs that job even after a failure, and passes it only when all passed', () => {
    const last = jobs.slice(jobs.indexOf('\n  ci-ok:\n'))
    expect(last).toContain('\n    if: always()\n')
    expect(last).toContain("RESULTS: ${{ join(needs.*.result, ' ') }}")
    expect(last).toContain('[ "$result" = success ] || exit 1')
  })

  it('gives every share of the web tests to a machine', () => {
    const shards = list(/^ {8}shard: \[(.*)\]$/m.exec(jobs)?.[1])
    expect(shards).toEqual(shards.map((_, i) => `${String(i + 1)}/${String(shards.length)}`))
    expect(jobs).toContain('pnpm test:web --shard=${{ matrix.shard }}')
  })
})
