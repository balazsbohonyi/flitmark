import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { checksums } from '../../scripts/checksums.ts'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flitmark-sums-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

it('writes one line for each file, with the published SHA-256 of its bytes', () => {
  writeFileSync(join(dir, 'setup.exe'), 'abc')
  writeFileSync(join(dir, 'portable.zip'), '')

  // The two test values of the SHA-256 standard: "abc" and no bytes at all.
  expect(checksums([join(dir, 'setup.exe'), join(dir, 'portable.zip')])).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  setup.exe\n' +
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  portable.zip\n',
  )
})
