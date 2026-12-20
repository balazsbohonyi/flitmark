#!/usr/bin/env node
/**
 * The app's version, which five files repeat. One command writes it and one checks it.
 *
 *   pnpm release:version 1.0.0-beta.2    write it in every file
 *   pnpm release:check v1.0.0-beta.2     fail unless every file has the version of this tag
 *
 * Only the version changes in each file. The rest keeps its bytes.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(import.meta.dirname, '..')

/** Each file, and the text around its version: what comes before it, the version, what follows. */
export const VERSION_FILES: readonly { file: string; pattern: RegExp }[] = [
  { file: 'package.json', pattern: /^(\s*"version": ")([^"]*)(")/m },
  { file: 'src-tauri/tauri.conf.json', pattern: /^(\s*"version": ")([^"]*)(")/m },
  { file: 'src-tauri/Cargo.toml', pattern: /^(version = ")([^"]*)(")/m },
  {
    file: 'src-tauri/Cargo.lock',
    pattern: /^(name = "flitmark"\r?\nversion = ")([^"]*)(")/m,
  },
  { file: 'src/platform/mock.ts', pattern: /^(export const MOCK_APP_VERSION = ')([^']*)(')/m },
]

/** Three numbers, and for a prerelease a hyphen and its name. Build metadata is not used here. */
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/

function assertVersion(version: string): void {
  if (!VERSION.test(version))
    throw new Error(`Not a version: ${version} (use 1.2.3 or 1.2.3-beta.4)`)
}

/** The version each file has now. Throws when a file has none. */
export function readVersions(root: string): { file: string; version: string }[] {
  return VERSION_FILES.map(({ file, pattern }) => {
    const version = pattern.exec(readFileSync(join(root, file), 'utf8'))?.[2]
    if (version === undefined) throw new Error(`No version found in ${file}`)
    return { file, version }
  })
}

/** Writes `version` in every file. Nothing is written when one of them has no place for it. */
export function setVersion(root: string, version: string): void {
  assertVersion(version)
  readVersions(root)
  for (const { file, pattern } of VERSION_FILES) {
    const path = join(root, file)
    const text = readFileSync(path, 'utf8')
    writeFileSync(
      path,
      text.replace(pattern, (_, before: string, _old, after: string) => before + version + after),
    )
  }
}

/** The version a tag names. Throws, naming the files, when any file has another one. */
export function checkTag(root: string, tag: string): string {
  if (!tag.startsWith('v')) throw new Error(`A release tag starts with "v": ${tag}`)
  const version = tag.slice(1)
  assertVersion(version)
  const wrong = readVersions(root).filter((found) => found.version !== version)
  if (wrong.length > 0) {
    const list = wrong.map((found) => `  ${found.file} has ${found.version}`).join('\n')
    throw new Error(`The tag ${tag} does not match:\n${list}`)
  }
  return version
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [action, value] = process.argv.slice(2)
  try {
    if (action === 'set' && value !== undefined) {
      setVersion(ROOT, value)
      console.log(`Set ${value} in ${VERSION_FILES.length} files`)
    } else if (action === 'check' && value !== undefined) {
      console.log(checkTag(ROOT, value))
    } else {
      throw new Error('usage: version.ts set <version> | check <tag>')
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
