#!/usr/bin/env node
/**
 * Writes the SHA-256 checksum of each file, in the form `sha256sum -c` reads.
 *
 *   pnpm release:checksums <file...>    write release/SHA256SUMS.txt
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT_DIR = resolve(import.meta.dirname, '..', 'release')

/** One line for each file: the checksum, two spaces and the name without its folder. */
export function checksums(files: readonly string[]): string {
  return files
    .map((file) => {
      const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
      return `${hash}  ${basename(file)}\n`
    })
    .join('')
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2)
  try {
    if (files.length === 0) throw new Error('usage: checksums.ts <file...>')
    const text = checksums(files)
    mkdirSync(OUT_DIR, { recursive: true })
    writeFileSync(join(OUT_DIR, 'SHA256SUMS.txt'), text)
    process.stdout.write(text)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
