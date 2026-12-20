import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkTag, readVersions, setVersion, VERSION_FILES } from '../../scripts/version.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')
const files = VERSION_FILES.map(({ file }) => file)

let copy = ''

beforeEach(() => {
  copy = mkdtempSync(join(tmpdir(), 'flitmark-version-'))
  for (const file of files) {
    mkdirSync(dirname(join(copy, file)), { recursive: true })
    cpSync(join(ROOT, file), join(copy, file))
  }
})

afterEach(() => {
  rmSync(copy, { recursive: true, force: true })
})

describe('setting the version', () => {
  it('writes it in all five files and changes nothing else', () => {
    const before = readVersions(copy)
    const texts = files.map((file) => readFileSync(join(copy, file), 'utf8'))

    setVersion(copy, '2.3.4-rc.5')

    expect(readVersions(copy)).toEqual(files.map((file) => ({ file, version: '2.3.4-rc.5' })))
    files.forEach((file, index) => {
      const old = before[index]?.version ?? ''
      const now = readFileSync(join(copy, file), 'utf8')
      expect(
        now.replace('2.3.4-rc.5', () => old),
        file,
      ).toBe(texts[index])
    })
  })

  it.each(['1.2', 'v1.2.3', '1.2.3-', '01.2.3', 'latest'])('refuses %s', (version) => {
    expect(() => {
      setVersion(copy, version)
    }).toThrow('Not a version')
  })

  it('writes nothing when one file has no version', () => {
    writeFileSync(join(copy, 'src/platform/mock.ts'), '')
    const before = readFileSync(join(copy, 'package.json'), 'utf8')
    expect(() => {
      setVersion(copy, '9.9.9')
    }).toThrow('No version found in src/platform/mock.ts')
    expect(readFileSync(join(copy, 'package.json'), 'utf8')).toBe(before)
  })
})

describe('checking a tag', () => {
  it('accepts the tag when every file agrees', () => {
    setVersion(copy, '2.0.0')
    expect(checkTag(copy, 'v2.0.0')).toBe('2.0.0')
  })

  it.each(files)('fails and names %s when only that file differs', (file) => {
    setVersion(copy, '2.0.0')
    const path = join(copy, file)
    writeFileSync(path, readFileSync(path, 'utf8').replace('2.0.0', '2.0.1'))

    let message = ''
    try {
      checkTag(copy, 'v2.0.0')
    } catch (error) {
      message = String(error)
    }
    expect(message).toContain(`${file} has 2.0.1`)
    expect(message.match(/ has /g)).toHaveLength(1)
  })

  it('refuses a tag without the v', () => {
    setVersion(copy, '2.0.0')
    expect(() => checkTag(copy, '2.0.0')).toThrow('starts with "v"')
  })
})

it('has one version in the project itself', () => {
  expect(new Set(readVersions(ROOT).map(({ version }) => version)).size).toBe(1)
})
