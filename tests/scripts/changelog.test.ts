import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { releaseNotes, sections } from '../../scripts/changelog'

const root = resolve(import.meta.dirname, '../..')
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8')

describe('CHANGELOG.md (ISC-1537)', () => {
  it('has Unreleased first and the current version right after it', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string }
    const names = sections(read('CHANGELOG.md')).map((section) => section.name)
    expect(names.slice(0, 2)).toEqual(['Unreleased', version])
  })
})

describe('the release notes (ISC-1542)', () => {
  const sample = [
    '# Changelog',
    '',
    '## Unreleased',
    '',
    'Soon.',
    '',
    '## 1.1.0 — 2027-02-01',
    '',
    '### Editing',
    '',
    '- **One.** A `##` in the text — and a dash.',
    '',
    '    ## indented, so not a heading',
    '',
    '## 1.0.0 — 2027-01-01',
    '',
    'First.',
    '',
    '## 1.0.0-beta.2 — not released yet',
    '',
    'Beta.',
    '',
    '## 0.9.0 — 2026-12-01',
    '',
  ].join('\n')

  it('are exactly the section of the version, whatever the line ends', () => {
    const notes =
      '### Editing\n\n- **One.** A `##` in the text — and a dash.\n\n    ## indented, so not a heading'
    expect(releaseNotes(sample, '1.1.0')).toBe(notes)
    expect(releaseNotes(sample.replaceAll('\n', '\r\n'), '1.1.0')).toBe(notes)
    expect(releaseNotes(sample, '1.0.0')).toBe('First.')
  })

  it('fail for a version with no section, also when a longer one has it', () => {
    expect(() => releaseNotes(sample, '2.0.0')).toThrow('no section for 2.0.0')
    expect(() => releaseNotes(sample, '1.0.0-beta')).toThrow('no section for 1.0.0-beta')
  })

  it('fail for an empty section and for a heading with no date', () => {
    expect(() => releaseNotes(sample, '0.9.0')).toThrow('is empty')
    expect(() => releaseNotes(sample, '1.0.0-beta.2')).toThrow('needs its date')
  })
})
