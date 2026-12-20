/**
 * Reads `CHANGELOG.md`: one `## ` heading for each version, `Unreleased` first, then the newest.
 *
 *   node --disable-warning=ExperimentalWarning scripts/changelog.ts <version>   print its notes
 *
 * Exits 1 when the version has no section, when the section is empty, or when its heading has no
 * date yet. The release workflow uses the printed text as the notes of the release.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface Section {
  /** `Unreleased`, or the version. */
  readonly name: string
  /** What follows the dash in the heading: the date of the release. */
  readonly date: string
  /** The text below the heading, without blank lines around it. */
  readonly body: string
}

export function sections(changelog: string): Section[] {
  return changelog
    .replaceAll('\r\n', '\n')
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const [heading = '', ...rest] = part.split('\n')
      const [name = '', date = ''] = heading.split(' — ')
      return { name: name.trim(), date: date.trim(), body: rest.join('\n').trim() }
    })
}

/** The notes of one version, exactly as the changelog has them. Throws when they are not ready. */
export function releaseNotes(changelog: string, version: string): string {
  const section = sections(changelog).find(({ name }) => name === version)
  if (section === undefined) throw new Error(`CHANGELOG.md has no section for ${version}`)
  if (section.body === '') throw new Error(`The section for ${version} in CHANGELOG.md is empty`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(section.date)) {
    throw new Error(`The heading of ${version} in CHANGELOG.md needs its date: "— YYYY-MM-DD"`)
  }
  return section.body
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const version = process.argv[2]
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'CHANGELOG.md')
  try {
    if (version === undefined) throw new Error('usage: changelog.ts <version>')
    process.stdout.write(`${releaseNotes(readFileSync(file, 'utf8'), version)}\n`)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
