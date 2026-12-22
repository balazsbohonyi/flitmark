#!/usr/bin/env node
/**
 * Builds the app icons from the two drawings in `scripts/icons/`.
 *
 *   pnpm icons            rewrite every file in src-tauri/icons, src/assets/icon.png for About, and
 *                         public/favicon.svg for the page
 *   pnpm icons --check    exit 1 when a file on disk is not what a run would write
 *
 * `icon.svg` is the folded F. `icon-small.svg` is the same letter without the folds, which are only
 * noise at 16 px, and goes into the 16 px layer of `icon.ico` and, as it is, into the favicon.
 * `tauri icon` draws both. The result is the same on every run: the parts of `icon.icns`, which the
 * CLI writes in a random order, are sorted.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ICONS = 'src-tauri/icons'
/** Not needed for a desktop app, or not named in `tauri.conf.json`. */
const LEFT_OUT = new Set(['android', 'ios', '64x64.png'])

export interface IcoLayer {
  size: number
  fields: Buffer
  data: Buffer
}

/** The layers of an .ico file: the size in pixels, the fixed fields of the entry, and the picture. */
export function readIco(buffer: Buffer): IcoLayer[] {
  return Array.from({ length: buffer.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16
    const start = buffer.readUInt32LE(entry + 12)
    return {
      size: buffer.readUInt8(entry) || 256,
      fields: buffer.subarray(entry, entry + 8),
      data: buffer.subarray(start, start + buffer.readUInt32LE(entry + 8)),
    }
  })
}

export function writeIco(layers: readonly IcoLayer[]): Buffer {
  const head = Buffer.alloc(6 + layers.length * 16)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(layers.length, 4)
  let offset = head.length
  layers.forEach(({ fields, data }, i) => {
    const entry = 6 + i * 16
    fields.copy(head, entry)
    head.writeUInt32LE(data.length, entry + 8)
    head.writeUInt32LE(offset, entry + 12)
    offset += data.length
  })
  return Buffer.concat([head, ...layers.map((layer) => layer.data)])
}

/** The same .icns file with its parts in order of their type. */
export function sortIcns(buffer: Buffer): Buffer {
  const parts: Buffer[] = []
  for (let at = 8; at < buffer.length; at += buffer.readUInt32BE(at + 4)) {
    parts.push(buffer.subarray(at, at + buffer.readUInt32BE(at + 4)))
  }
  parts.sort((a, b) => Buffer.compare(a.subarray(0, 4), b.subarray(0, 4)))
  return Buffer.concat([buffer.subarray(0, 8), ...parts])
}

function tauriIcon(args: readonly string[]): void {
  // One fixed command line, run through the shell only so Windows finds pnpm.cmd.
  const result = spawnSync(`pnpm tauri icon ${args.map((arg) => `"${arg}"`).join(' ')}`, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  })
  if (result.status !== 0) throw new Error(`tauri icon failed:\n${result.stdout}${result.stderr}`)
}

/** Every icon file by its path in the repository. */
export function buildIcons(): { files: Map<string, Buffer>; small: Buffer } {
  const temp = mkdtempSync(join(tmpdir(), 'flitmark-icons-'))
  try {
    tauriIcon(['scripts/icons/icon.svg', '-o', join(temp, 'big')])
    tauriIcon(['scripts/icons/icon-small.svg', '-o', join(temp, 'small'), '-p', '16'])
    const files = new Map<string, Buffer>()
    const drawn = (name: string): Buffer => {
      const data = files.get(`${ICONS}/${name}`)
      if (data === undefined) throw new Error(`tauri icon wrote no ${name}`)
      return data
    }
    for (const name of readdirSync(join(temp, 'big')).sort()) {
      if (!LEFT_OUT.has(name)) files.set(`${ICONS}/${name}`, readFileSync(join(temp, 'big', name)))
    }
    const small = readFileSync(join(temp, 'small', '16x16.png'))
    const layers = readIco(drawn('icon.ico')).map((layer) =>
      layer.size === 16 ? { ...layer, data: small } : layer,
    )
    // The 32 px layer goes first: it is the one a reader that takes only the first layer should get.
    const first = layers.filter((layer) => layer.size === 32)
    const rest = layers.filter((layer) => layer.size !== 32)
    files.set(`${ICONS}/icon.ico`, writeIco([...first, ...rest]))
    files.set(`${ICONS}/icon.icns`, sortIcns(drawn('icon.icns')))
    files.set('src/assets/icon.png', drawn('icon.png'))
    // Without a favicon WebView2 asks for /favicon.ico and logs a 404 in the console.
    files.set('public/favicon.svg', readFileSync(join(ROOT, 'scripts/icons/icon-small.svg')))
    return { files, small }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const { files } = buildIcons()
  if (process.argv.includes('--check')) {
    const stale = [...files].filter(([path, data]) => {
      const full = join(ROOT, path)
      return !existsSync(full) || !readFileSync(full).equals(data)
    })
    for (const [path] of stale) console.error(`${path} is out of date: run pnpm icons`)
    process.exitCode = stale.length > 0 ? 1 : 0
  } else {
    for (const [path, data] of files) writeFileSync(join(ROOT, path), data)
    console.log(`wrote ${String(files.size)} icon files`)
  }
}
