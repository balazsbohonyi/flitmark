#!/usr/bin/env node
/**
 * Builds the portable download from a finished release build: the app, the marker that turns on
 * portable mode, a readme and the license texts, all at the root of the zip.
 *
 *   pnpm release:zip    write release/Flitmark_<version>_x64-portable.zip
 *
 * The license texts are the ones `tauri.conf.json` puts in the installer, so both downloads carry
 * the same. Windows only: it packs with the `tar` that comes with Windows.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')
const APP = 'flitmark.exe'
const MARKER = 'flitmark.portable'
const README = 'README.txt'

interface TauriConfig {
  readonly version: string
  readonly bundle: { readonly resources: Readonly<Record<string, string>> }
}

/** Not the `tar` on the path: Git for Windows brings one that cannot write a zip. */
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

/** The names inside a zip, as the archive has them. */
export function listZip(zip: string): string[] {
  return execFileSync(TAR, ['-tf', zip], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean)
}

/** Packs `exe` with the files beside it from `root`, and returns the path of the zip in `outDir`. */
export function buildPortableZip(root: string, exe: string, outDir: string): string {
  const config = JSON.parse(
    readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'),
  ) as TauriConfig
  const files: readonly (readonly [from: string, name: string])[] = [
    [exe, APP],
    [join(root, 'scripts', 'portable', README), README],
    ...Object.entries(config.bundle.resources).map(
      ([from, name]) => [join(root, 'src-tauri', from), name] as const,
    ),
  ]
  const zip = join(outDir, `Flitmark_${config.version}_x64-portable.zip`)
  const stage = mkdtempSync(join(tmpdir(), 'flitmark-zip-'))
  try {
    for (const [from, name] of files) copyFileSync(from, join(stage, name))
    writeFileSync(join(stage, MARKER), '')
    mkdirSync(outDir, { recursive: true })
    rmSync(zip, { force: true })
    const names = [...files.map(([, name]) => name), MARKER]
    execFileSync(TAR, ['-a', '-cf', zip, '-C', stage, ...names])
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
  return zip
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const exe = join(ROOT, 'src-tauri', 'target', 'release', APP)
    const zip = buildPortableZip(ROOT, exe, join(ROOT, 'release'))
    console.log(`${zip}\n${listZip(zip).join('\n')}`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
