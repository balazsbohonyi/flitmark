#!/usr/bin/env node
/**
 * Builds the list of third-party software that ships in Flitmark, for the Licenses dialog (P9.3-T59).
 *
 *   node scripts/build-licenses.mjs           rewrite src/features/licenses/licenses.csv
 *   node scripts/build-licenses.mjs --check   exit 1 when the file on disk is not what a run would write
 *
 * Sources: the production npm tree (`pnpm licenses list --prod`), the crates of the Windows release
 * build (`cargo tree -e normal`, which leaves out build scripts and test code), the two dev packages
 * whose text ends up in the stylesheet bundle (`SHIPPED_DEV`), and `scripts/licenses-extra.csv` for
 * what no package manager knows: icon sets and the like. An extras row replaces a generated row of
 * the same name and version, and is how a missing license is filled in.
 *
 * Columns: software, version, license, software_url, license_url. Every address is https. A license
 * address is the SPDX page of the first license in the expression, or the software's own page when
 * the license is not an SPDX id. Rows are sorted by name (a leading "@" ignored, case ignored), then
 * by version. The same file is read by the Licenses dialog and, as the only list of addresses the app
 * may open, by the Rust command `open_license_link`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src/features/licenses/licenses.csv')
const EXTRA = join(ROOT, 'scripts/licenses-extra.csv')
const HEADER = ['software', 'version', 'license', 'software_url', 'license_url']

/** Dev packages whose code or text is part of what ships (Tailwind's base styles, the animation CSS). */
const SHIPPED_DEV = ['tailwindcss', 'tw-animate-css']

/** The sort key: the name without a leading "@", in lower case. */
export function sortKey(name) {
  return name.replace(/^@/, '').toLowerCase()
}

export function compareRows(a, b) {
  const ka = sortKey(a.software)
  const kb = sortKey(b.software)
  if (ka !== kb) return ka < kb ? -1 : 1
  return a.version.localeCompare(b.version, 'en', { numeric: true })
}

/** The SPDX page of the first license in an expression, or null when it is not a plain SPDX id. */
export function spdxUrl(license) {
  const first = license
    .replace(/[()]/g, ' ')
    .trim()
    .split(/\s+(?:OR|AND|WITH)\s+|\s*\/\s*/i)[0]
    ?.trim()
  if (!first || !/^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(first)) return null
  if (/^(UNKNOWN|CUSTOM|SEE|NONE|UNLICENSED)$/i.test(first)) return null
  return `https://spdx.org/licenses/${first}.html`
}

function https(url) {
  const text = (url ?? '')
    .trim()
    .replace(/^git\+/, '')
    .replace(/\.git$/, '')
    .replace(/^http:\/\//, 'https://')
  return /^https:\/\/[^\s"]+$/.test(text) ? text : null
}

function row(software, version, license, softwareUrl, fallbackUrl) {
  const site = https(softwareUrl) ?? fallbackUrl
  return {
    software,
    version,
    license,
    software_url: site,
    license_url: spdxUrl(license) ?? site,
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr || result.error}`)
  }
  return result.stdout
}

function npmRows(args, keep) {
  // One fixed command line, run through the shell only so Windows finds pnpm.cmd.
  const json = JSON.parse(run(['pnpm', ...args].join(' '), [], { shell: true }))
  const rows = []
  for (const packages of Object.values(json)) {
    for (const pkg of packages) {
      if (!keep(pkg.name)) continue
      for (const version of pkg.versions) {
        rows.push(
          row(
            pkg.name,
            version,
            pkg.license,
            pkg.homepage,
            `https://www.npmjs.com/package/${pkg.name}`,
          ),
        )
      }
    }
  }
  return rows
}

function crateRows() {
  const out = run(
    'cargo',
    [
      'tree',
      '-e',
      'normal',
      '--target',
      'x86_64-pc-windows-msvc',
      '--prefix',
      'none',
      '--format',
      '{p}|{l}|{r}',
    ],
    { cwd: join(ROOT, 'src-tauri') },
  )
  const rows = []
  for (const line of out.split(/\r?\n/)) {
    if (line.trim() === '') continue
    const [what = '', license = '', repository = ''] = line.split('|')
    const match = /^(\S+) v(\S+)(?: \(([^)]*)\))?/.exec(what)
    if (!match) throw new Error(`Cannot read the cargo tree line: ${line}`)
    const [, name = '', version = '', origin = ''] = match
    if (name === 'flitmark' || /[\\/]/.test(origin)) continue
    rows.push(
      row(
        name,
        version,
        license.trim() === '' ? 'UNKNOWN' : license.trim(),
        repository.replace(/\s*\(\*\)\s*$/, ''),
        `https://crates.io/crates/${name}`,
      ),
    )
  }
  return rows
}

/** One CSV record, split into fields with double-quote escaping. */
export function parseCsvLine(line) {
  const fields = []
  let field = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      fields.push(field)
      field = ''
    } else field += ch
  }
  fields.push(field)
  return fields
}

const quote = (value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)

export function toCsv(rows) {
  return (
    [HEADER.join(','), ...rows.map((r) => HEADER.map((key) => quote(r[key])).join(','))].join(
      '\n',
    ) + '\n'
  )
}

function extraRows() {
  if (!existsSync(EXTRA)) return []
  const lines = readFileSync(EXTRA, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
  const [head, ...body] = lines
  if (head !== HEADER.join(','))
    throw new Error(`${EXTRA}: the first line must be ${HEADER.join(',')}`)
  return body.map((line) => {
    const fields = parseCsvLine(line)
    if (fields.length !== HEADER.length)
      throw new Error(`${EXTRA}: ${HEADER.length} columns needed: ${line}`)
    return Object.fromEntries(HEADER.map((key, at) => [key, fields[at] ?? '']))
  })
}

export function buildRows() {
  const generated = [
    ...npmRows(['licenses', 'list', '--prod', '--json'], () => true),
    ...npmRows(['licenses', 'list', '--json'], (name) => SHIPPED_DEV.includes(name)),
    ...crateRows(),
  ]
  const byKey = new Map()
  for (const r of [...generated, ...extraRows()]) {
    const key = `${r.software}\u0000${r.version}`
    // The same package reached twice is one row; an extras row, read last, wins.
    byKey.set(key, r)
  }
  const rows = [...byKey.values()].sort(compareRows)
  const missing = rows.filter((r) => r.license === 'UNKNOWN' || r.license === '')
  return { rows, missing }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check')
  const { rows, missing } = buildRows()
  const text = toCsv(rows)
  if (missing.length > 0) {
    console.error('No license is known for:')
    for (const r of missing) console.error(`  ${r.software} ${r.version}`)
    console.error(
      'Add a row for each to scripts/licenses-extra.csv (same name and version), then run again.',
    )
    process.exit(1)
  }
  if (check) {
    const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n') : ''
    if (now !== text) {
      console.error(
        'src/features/licenses/licenses.csv is out of date: run node scripts/build-licenses.mjs',
      )
      process.exit(1)
    }
    console.log(`licenses.csv is current (${rows.length} rows)`)
  } else {
    writeFileSync(OUT, text)
    console.log(`wrote ${rows.length} rows to src/features/licenses/licenses.csv`)
  }
}
