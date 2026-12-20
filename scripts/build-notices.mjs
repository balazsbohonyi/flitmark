#!/usr/bin/env node
/**
 * Writes THIRD-PARTY-NOTICES.txt: the full license text of every row of the Licenses dialog
 * (`src/features/licenses/licenses.csv`). The installer and the portable zip ship it.
 *
 *   node scripts/build-notices.mjs                rewrite the file
 *   node scripts/build-notices.mjs --check        exit 1 when the file is not what a run would write
 *   node scripts/build-notices.mjs --rows <csv>   read the rows from another file (the tests do this)
 *
 * The texts come from the installed packages and crates. Where a package ships none, it comes from
 * `scripts/license-texts/`: `sources.json` there maps a name to files, each with its origin. A row
 * with no text, or with texts that are not its license, stops the run. The same text is written once,
 * and the list at the top says which texts belong to each package.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCsvLine } from './build-licenses.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'THIRD-PARTY-NOTICES.txt')
const TEXTS = join(ROOT, 'scripts/license-texts')
const LICENSE_FILE = /^(?:licen[cs]es?|copying|copyright|notice|unlicense|ofl)(?:[-_.].*)?$/i
const NOT_TEXT = /\.(?:html?|json|js|ts|rs|toml|spdx|css|png)$/i

/** Words only the real text of a license has, with the line breaks taken out. */
const MARKERS = {
  '0BSD': /Permission to use, copy, modify, and\/or distribute this software for any purpose/i,
  'Apache-2.0': /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/i,
  'BSD-2-Clause': /Redistributions in binary form must reproduce/i,
  'BSD-3-Clause': /Neither the name|names? of (?:the|its|any) .{0,80}contributors/i,
  'BSL-1.0': /Boost Software License/i,
  'CC0-1.0': /Creative Commons.{0,40}CC0|CC0 1\.0 Universal/i,
  ISC: /Permission to use, copy, modify, and(?:\/or)? distribute this software for any purpose/i,
  MIT: /Permission is hereby granted, free of charge, to any person obtaining/i,
  'MPL-2.0': /Mozilla Public License,? (?:Version|v\.?) ?2\.0/i,
  'OFL-1.1': /SIL OPEN FONT LICENSE/i,
  'Unicode-3.0': /UNICODE LICENSE V3/i,
  Unlicense: /This is free and unencumbered software released into the public domain/i,
  Zlib: /This software is provided 'as-is', without any express or implied warranty/i,
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  })
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr || result.error}`)
  return result.stdout
}

/** The folder of every installed package and crate, by "name version". */
function folders() {
  const found = new Map()
  // One fixed command line, run through the shell only so Windows finds pnpm.cmd.
  for (const packages of Object.values(
    JSON.parse(run('pnpm licenses list --json', [], { shell: true })),
  )) {
    for (const pkg of packages) {
      pkg.versions.forEach((version, i) => {
        found.set(`${pkg.name} ${version}`, pkg.paths[i] ?? pkg.paths[0])
      })
    }
  }
  const metadata = JSON.parse(
    run(
      'cargo',
      [
        'metadata',
        '--format-version',
        '1',
        '--locked',
        '--filter-platform',
        'x86_64-pc-windows-msvc',
      ],
      { cwd: join(ROOT, 'src-tauri') },
    ),
  )
  for (const crate of metadata.packages)
    found.set(`${crate.name} ${crate.version}`, dirname(crate.manifest_path))
  return found
}

/** A text with plain line ends, no spaces at the end of a line and no blank lines around it. */
const tidy = (text) =>
  text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f]+$/gm, '')
    .replace(/^\n+|\n+$/g, '')

function textsIn(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => LICENSE_FILE.test(entry.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const path = join(folder, entry.name)
      if (statSync(path).isDirectory())
        return readdirSync(path)
          .sort()
          .filter((name) => !NOT_TEXT.test(name))
          .map((name) => tidy(readFileSync(join(path, name), 'utf8')))
      return NOT_TEXT.test(entry.name) ? [] : [tidy(readFileSync(path, 'utf8'))]
    })
    .filter((text) => text !== '')
}

/**
 * What a license expression still needs, or null when the texts cover it: every part of an AND, and
 * one of each OR (`A/B` is the old way to write OR).
 */
function missingLicense(expression, texts) {
  const flat = texts.map((text) => text.replace(/\s+/g, ' '))
  for (const part of expression.split(/\s+AND\s+/)) {
    const choices = part
      .replace(/[()]/g, '')
      .split(/\s+OR\s+|\s*\/\s*/)
      .map((choice) => choice.trim().split(/\s+WITH\s+/)[0] ?? '')
    const met = choices.some((id) => MARKERS[id] && flat.some((text) => MARKERS[id].test(text)))
    if (!met) return choices.join(' or ')
  }
  return null
}

export function buildNotices(rowsFile) {
  const rows = readFileSync(rowsFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .slice(1)
    .map(parseCsvLine)
  const installed = folders()
  const sources = JSON.parse(readFileSync(join(TEXTS, 'sources.json'), 'utf8'))
  const numbers = new Map()
  const list = []
  const missing = []
  for (const [name = '', version = '', license = ''] of rows) {
    const folder = installed.get(`${name} ${version}`)
    const own = folder === undefined ? [] : textsIn(folder)
    const kept = (sources[name]?.files ?? []).map((file) =>
      tidy(readFileSync(join(ROOT, file), 'utf8')),
    )
    const texts = [...new Set([...own, ...kept])]
    const lacking = missingLicense(license, texts)
    const title = `${name} ${version}`.trim()
    if (lacking !== null) missing.push(`${title}: no text of ${lacking} (${folder ?? 'no folder'})`)
    for (const text of texts) if (!numbers.has(text)) numbers.set(text, numbers.size + 1)
    list.push(`${title} | ${license} | ${texts.map((text) => `[${numbers.get(text)}]`).join(' ')}`)
  }
  const rule = '='.repeat(80)
  const text = [
    'Third-party notices',
    '===================',
    '',
    'Flitmark is built with the software below. Each line has a name and version, its license, and',
    'the numbers of its texts further down. The same text is printed once.',
    '',
    ...list,
    ...[...numbers].flatMap(([body, number]) => ['', rule, `[${number}]`, rule, '', body]),
    '',
  ].join('\n')
  return { text, missing, count: rows.length, texts: numbers.size }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--rows')
  const rowsFile =
    at === -1 ? join(ROOT, 'src/features/licenses/licenses.csv') : resolve(process.argv[at + 1])
  const { text, missing, count, texts } = buildNotices(rowsFile)
  if (missing.length > 0) {
    console.error('No license text for:')
    for (const line of missing) console.error(`  ${line}`)
    console.error('Add the text to scripts/license-texts/ and name it in sources.json.')
    process.exitCode = 1
  } else if (process.argv.includes('--check')) {
    const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n') : ''
    if (now !== text) {
      console.error('THIRD-PARTY-NOTICES.txt is out of date: run node scripts/build-notices.mjs')
      process.exitCode = 1
    } else console.log(`THIRD-PARTY-NOTICES.txt is current (${count} rows, ${texts} texts)`)
  } else {
    writeFileSync(OUT, text)
    console.log(`wrote ${count} rows and ${texts} texts to THIRD-PARTY-NOTICES.txt`)
  }
}
