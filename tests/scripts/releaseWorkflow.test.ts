import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const WORKFLOWS = resolve(import.meta.dirname, '..', '..', '.github', 'workflows')
const read = (name: string) => readFileSync(join(WORKFLOWS, name), 'utf8').replaceAll('\r\n', '\n')
const release = read('release.yml')

/** The commands, with lines that end in a backslash joined and comments left out. */
const commands = release.replace(/\\\n\s*/g, '').replace(/^\s*#.*$/gm, '')

describe('the release workflow', () => {
  it('only ever makes a draft', () => {
    const creates = commands.split('\n').filter((line) => line.includes('gh release'))
    expect(creates).toHaveLength(1)
    expect(creates[0]).toContain('gh release create')
    expect(creates[0]).toMatch(/ --draft /)
  })

  it('has no other way to publish', () => {
    expect(commands).not.toMatch(/--draft=false|gh api|release edit|tauri-action|action-gh-release/)
  })

  it('marks a version with a hyphen as a prerelease', () => {
    expect(commands).toContain("PRERELEASE: ${{ contains(github.ref_name, '-') }}")
    expect(commands).toContain('--prerelease="$PRERELEASE"')
  })

  it('runs for version tags only', () => {
    expect(release).toContain("on:\n  push:\n    tags: ['v*']\n\npermissions")
  })

  it('checks the tag and the changelog before it builds', () => {
    const order = ['version.ts check', 'changelog.ts', 'tauri build', 'release:zip', 'checksums']
    const at = order.map((step) => commands.indexOf(step))
    expect(at).not.toContain(-1)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  it('uses the same action versions as CI', () => {
    const uses = (text: string) => [...text.matchAll(/uses: (\S+)/g)].map((match) => match[1])
    const ci = new Set(uses(read('ci.yml')))
    const others = [...uses(release), ...uses(read('macos.yml'))]
    expect(others.filter((action) => !ci.has(action))).toEqual([])
    expect(readdirSync(WORKFLOWS).sort()).toEqual(['ci.yml', 'macos.yml', 'release.yml'])
  })
})
