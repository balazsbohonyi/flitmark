import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildPortableZip, listZip } from '../../scripts/portable-zip.ts'
import { readVersions } from '../../scripts/version.ts'

const ROOT = resolve(import.meta.dirname, '..', '..')

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flitmark-portable-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

it('holds the app, the marker, the readme and the licenses, all at the root', () => {
  const exe = join(dir, 'built.exe')
  writeFileSync(exe, 'not a real app')

  const zip = buildPortableZip(ROOT, exe, join(dir, 'out'))

  expect(listZip(zip).sort()).toEqual([
    'LICENSE',
    'README.txt',
    'THIRD-PARTY-NOTICES.txt',
    'file-icons-LICENSE.txt',
    'flitmark.exe',
    'flitmark.portable',
    'fonts-LICENSE.txt',
  ])
  expect(basename(zip)).toBe(`Flitmark_${readVersions(ROOT)[0]?.version ?? ''}_x64-portable.zip`)
})

it('fails when the app was not built', () => {
  expect(() => buildPortableZip(ROOT, join(dir, 'missing.exe'), dir)).toThrow('missing.exe')
})
