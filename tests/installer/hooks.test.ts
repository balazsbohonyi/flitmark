/**
 * The installer's opt-in association (P10-T3: ISC-1567 and ISC-1568, the automated half of ISC-165 and
 * ISC-1559). `src-tauri/windows/hooks.nsh` is compiled into a small harness with the
 * NSIS that Tauri uses, its registry places moved under a key of this test's own, and every case is
 * run against that key. The real installer, on a clean Windows, is the claims' manual half.
 *
 * Runs on Windows with Tauri's NSIS (`%LOCALAPPDATA%\tauri\NSIS`, or `MAKENSIS`); skipped elsewhere.
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '../..')
const MAKENSIS =
  process.env.MAKENSIS ?? join(process.env.LOCALAPPDATA ?? '', 'tauri', 'NSIS', 'makensis.exe')
const available = process.platform === 'win32' && existsSync(MAKENSIS)

const BASE = `Software\\FlitmarkHookTest\\${randomUUID()}`
const CLASSES = `${BASE}\\Classes`
const SAVED = `${BASE}\\Flitmark\\Associations`
const EXTS = `${BASE}\\FileExts`
const TOASTS = `${BASE}\\Toasts`
const PROGID = 'Flitmark.Markdown'
const COMMAND = '"C:\\Apps\\Flitmark Test\\flitmark.exe" "%1"'

let folder = ''
let harness = ''

function reg(...args: string[]): string {
  return execFileSync('reg', args, {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
}

/** The value `name` of `key` under HKCU (`''` for the default value), or null when it is not there. */
function read(key: string, name = ''): string | number | null {
  let out: string
  try {
    out = reg('query', `HKCU\\${key}`, ...(name === '' ? ['/ve'] : ['/v', name]))
  } catch {
    return null
  }
  const line = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => /\bREG_(SZ|DWORD)\b/.test(l))
  if (line === undefined) return null
  const [, type, value = ''] = /\b(REG_SZ|REG_DWORD)\s*(.*)$/.exec(line) ?? []
  // A default value that was never set reads as "(value not set)".
  if (name === '' && /value not set/i.test(out) && value === '') return null
  return type === 'REG_DWORD' ? Number(value) : value
}

/** Whether `key` holds a value called `name`, of any type. */
function hasValue(key: string, name: string): boolean {
  try {
    reg('query', `HKCU\\${key}`, '/v', name)
    return true
  } catch {
    return false
  }
}

function keyExists(key: string): boolean {
  try {
    reg('query', `HKCU\\${key}`)
    return true
  } catch {
    return false
  }
}

function write(key: string, name: string, value: string): void {
  reg('add', `HKCU\\${key}`, ...(name === '' ? ['/ve'] : ['/v', name]), '/d', value, '/f')
}

function run(step: 'install' | 'uninstall', options: Record<string, string> = {}): void {
  const args = [`/step=${step}`, ...Object.entries(options).map(([k, v]) => `/${k}=${v}`)]
  execFileSync(harness, args, { windowsHide: true })
}

/** What the test reads after each step: both extensions and the file type. */
function state() {
  return {
    md: read(`${CLASSES}\\.md`),
    markdown: read(`${CLASSES}\\.markdown`),
    command: read(`${CLASSES}\\${PROGID}\\shell\\open\\command`),
  }
}

describe.skipIf(!available)('the opt-in association in the installer', () => {
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), 'flitmark-hooks-'))
    harness = join(folder, 'harness.exe')
    execFileSync(
      MAKENSIS,
      [
        '/V2',
        `/DOUT=${harness}`,
        `/DHOOKS=${join(ROOT, 'src-tauri', 'windows', 'hooks.nsh')}`,
        `/DFM_CLASSES=${CLASSES}`,
        `/DFM_SAVED=${SAVED}`,
        `/DFM_SAVED_PARENT=${BASE}\\Flitmark`,
        `/DFM_FILEEXTS=${EXTS}`,
        `/DFM_TOASTS=${TOASTS}`,
        join(ROOT, 'tests', 'installer', 'harness.nsi'),
      ],
      { windowsHide: true },
    )
  }, 60_000)

  beforeEach(() => {
    try {
      reg('delete', `HKCU\\${BASE}`, '/f')
    } catch {
      // Not there yet.
    }
    // Before: .md points to another app and is listed by one more, .markdown points nowhere.
    write(`${CLASSES}\\.md`, '', 'md_auto_file')
    write(`${CLASSES}\\.md`, 'Content Type', 'text/markdown')
    write(`${CLASSES}\\.md\\OpenWithProgids`, 'md_auto_file', '')
  })

  afterAll(() => {
    try {
      reg('delete', `HKCU\\Software\\FlitmarkHookTest`, '/f')
    } catch {
      // Already gone.
    }
    rmSync(folder, { recursive: true, force: true })
  })

  const before = { md: 'md_auto_file', markdown: null, command: null }

  it('changes nothing on No, nor silently, passively or in an update when the answer would be Yes', () => {
    run('install', { answer: 'no' })
    expect(state()).toEqual(before)
    for (const quiet of [{ quiet: '1' }, { passive: '1' }, { update: '1' }]) {
      run('install', { answer: 'yes', ...quiet })
      expect(state(), JSON.stringify(quiet)).toEqual(before)
    }
    expect(keyExists(SAVED)).toBe(false)
  })

  it('points both extensions to Flitmark on Yes, and keeps the other app in Open with', () => {
    run('install', { answer: 'yes' })
    expect(state()).toEqual({ md: PROGID, markdown: PROGID, command: COMMAND })
    expect(read(`${CLASSES}\\.md\\OpenWithProgids`, PROGID)).toBe('')
    expect(read(`${CLASSES}\\.md\\OpenWithProgids`, 'md_auto_file')).toBe('')
    expect(read(SAVED, '.md')).toBe('md_auto_file')
    expect(read(SAVED, '.markdown had none')).toBe(1)
  })

  it('puts the earlier values back on uninstall, also after a second install over the first', () => {
    run('install', { answer: 'yes' })
    // The second install does not ask, since both already point to Flitmark.
    run('install', { answer: 'no' })
    expect(state()).toEqual({ md: PROGID, markdown: PROGID, command: COMMAND })
    expect(read(SAVED, '.md')).toBe('md_auto_file')
    run('uninstall')
    expect(state()).toEqual(before)
    expect(read(`${CLASSES}\\.md`, 'Content Type')).toBe('text/markdown')
    expect(read(`${CLASSES}\\.md\\OpenWithProgids`, 'md_auto_file')).toBe('')
    expect(read(`${CLASSES}\\.md\\OpenWithProgids`, PROGID)).toBeNull()
    // Nothing of Flitmark is left: the file type, the record, and the key .markdown did not have.
    expect(keyExists(`${CLASSES}\\${PROGID}`)).toBe(false)
    expect(keyExists(`${BASE}\\Flitmark`)).toBe(false)
    expect(keyExists(`${CLASSES}\\.markdown`)).toBe(false)
  })

  it('never remembers itself, when a second Yes comes after another app took one extension', () => {
    run('install', { answer: 'yes' })
    write(`${CLASSES}\\.markdown`, '', 'Other.App')
    // Only one points to Flitmark now, so the second install asks again.
    run('install', { answer: 'yes' })
    expect(state()).toEqual({ md: PROGID, markdown: PROGID, command: COMMAND })
    expect(read(SAVED, '.md')).toBe('md_auto_file')
    expect(read(SAVED, '.markdown')).toBe('Other.App')
    run('uninstall')
    expect(state()).toEqual({ md: 'md_auto_file', markdown: 'Other.App', command: null })
  })

  it('leaves an extension another app has taken since, and still gives back the other one', () => {
    run('install', { answer: 'yes' })
    write(`${CLASSES}\\.md`, '', 'Other.App')
    run('uninstall')
    expect(state()).toEqual({ md: 'Other.App', markdown: null, command: null })
  })

  it('keeps an empty earlier value as empty, not as missing', () => {
    write(`${CLASSES}\\.md`, '', '')
    run('install', { answer: 'yes' })
    expect(read(SAVED, '.md')).toBe('')
    run('uninstall')
    expect(read(`${CLASSES}\\.md`)).toBe('')
  })

  /** What Windows writes itself once files of both types were opened, with Flitmark among others. */
  function seedWindowsRecords(): void {
    write(`${EXTS}\\.md\\OpenWithList`, 'a', 'Code.exe')
    write(`${EXTS}\\.md\\OpenWithList`, 'b', 'Flitmark.exe')
    write(`${EXTS}\\.md\\OpenWithList`, 'c', 'sublime_text.exe')
    write(`${EXTS}\\.md\\OpenWithList`, 'MRUList', 'cba')
    write(`${EXTS}\\.md\\OpenWithProgids`, 'md_auto_file', '')
    write(`${EXTS}\\.md\\OpenWithProgids`, PROGID, '')
    write(`${EXTS}\\.markdown\\OpenWithList`, 'a', 'flitmark.exe')
    write(`${EXTS}\\.markdown\\OpenWithList`, 'MRUList', 'a')
    write(`${EXTS}\\.markdown\\OpenWithProgids`, PROGID, '')
    write(TOASTS, `${PROGID}_.md`, '0')
    write(TOASTS, `${PROGID}_.markdown`, '0')
    write(TOASTS, 'md_auto_file_.md', '0')
  }

  it("removes Flitmark from Windows' own records on uninstall, and keeps every other app there", () => {
    run('install', { answer: 'yes' })
    seedWindowsRecords()
    run('uninstall')
    const mdList = `${EXTS}\\.md\\OpenWithList`
    expect([
      read(mdList, 'a'),
      read(mdList, 'b'),
      read(mdList, 'c'),
      read(mdList, 'MRUList'),
    ]).toEqual(['Code.exe', null, 'sublime_text.exe', 'ca'])
    expect(hasValue(`${EXTS}\\.md\\OpenWithProgids`, 'md_auto_file')).toBe(true)
    expect(hasValue(`${EXTS}\\.md\\OpenWithProgids`, PROGID)).toBe(false)
    expect(read(`${EXTS}\\.markdown\\OpenWithList`, 'a')).toBeNull()
    expect(read(`${EXTS}\\.markdown\\OpenWithList`, 'MRUList')).toBe('')
    expect(keyExists(`${EXTS}\\.markdown\\OpenWithProgids`)).toBe(false)
    expect([hasValue(TOASTS, `${PROGID}_.md`), hasValue(TOASTS, `${PROGID}_.markdown`)]).toEqual([
      false,
      false,
    ])
    expect(hasValue(TOASTS, 'md_auto_file_.md')).toBe(true)
  })

  it('changes nothing when the uninstall is part of an update', () => {
    run('install', { answer: 'yes' })
    seedWindowsRecords()
    run('uninstall', { update: '1' })
    expect(state()).toEqual({ md: PROGID, markdown: PROGID, command: COMMAND })
    expect(read(`${EXTS}\\.md\\OpenWithList`, 'b')).toBe('Flitmark.exe')
    expect(hasValue(`${EXTS}\\.markdown\\OpenWithProgids`, PROGID)).toBe(true)
    expect(hasValue(TOASTS, `${PROGID}_.md`)).toBe(true)
  })
})
