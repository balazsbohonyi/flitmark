/**
 * A workspace of 10,000 Markdown files and 50,000 headings for the heading search scenarios
 * (`heading-query`, `heading-first-query`, issue #94). Deterministic, like `indexWorkspace.ts`.
 *
 * Layout: `<out>/book-00 .. book-49/part-0 .. part-9/<name>.md`, 20 files in each part. A file holds
 * five headings with a few paragraphs under each, so it is about 2.5 KB: what a note is. Beside them
 * sit 1,000 `.txt` files, which hold no headings, and 200 Markdown files under `node_modules`, which
 * `#` must never offer.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BOOKS = 50
const PARTS = 10
const FILES_PER_PART = 20
const HEADINGS_PER_FILE = 5
/** What `#` searches in this workspace. */
export const HEADING_FILES = BOOKS * PARTS * FILES_PER_PART
export const HEADINGS = HEADING_FILES * HEADINGS_PER_FILE

/** The file that says a complete workspace is already there. It sits beside the tree, not in it. */
const markerFor = (out: string): string => `${out}.complete`

export const isHeadingWorkspaceWritten = (out: string): boolean => existsSync(markerFor(out))

const VERBS = ['Install', 'Configure', 'Review', 'Migrate', 'Deploy', 'Measure', 'Plan', 'Debug']
const THINGS = [
  'the parser',
  'a workspace',
  'release builds',
  'user settings',
  'the `index` file',
  'network access',
  'image paths',
  'keyboard shortcuts',
  '**strict** mode',
  'the café menu',
]
const STEMS = ['note', 'guide', 'report', 'design', 'meeting', 'recipe', 'journal', 'spec']
const PROSE =
  'The first draft kept every measurement beside the text, so a reader could follow the change ' +
  'from one page to the next without opening another file. Later drafts moved the numbers out. '

function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0')

/** Writes the workspace under `out`. */
export function writeHeadingWorkspace(out: string): void {
  const next = makeRng(0x4ead1465)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T
  let made = 0
  for (let book = 0; book < BOOKS; book++) {
    for (let part = 0; part < PARTS; part++) {
      const folder = join(out, `book-${pad(book, 2)}`, `part-${String(part)}`)
      mkdirSync(folder, { recursive: true })
      for (let file = 0; file < FILES_PER_PART; file++) {
        const lines: string[] = []
        for (let heading = 0; heading < HEADINGS_PER_FILE; heading++) {
          const level = heading === 0 ? '#' : heading % 2 === 1 ? '##' : '###'
          lines.push(`${level} ${pick(VERBS)} ${pick(THINGS)} ${String(made++)}`, '')
          lines.push(PROSE.repeat(1 + Math.floor(next() * 3)).trim(), '')
        }
        writeFileSync(join(folder, `${pick(STEMS)}-${pad(file, 3)}.md`), lines.join('\n'), 'utf8')
      }
      for (let file = 0; file < 2; file++) {
        writeFileSync(join(folder, `data-${String(file)}.txt`), '# not a heading\n', 'utf8')
      }
    }
  }
  const excluded = join(out, 'node_modules', 'pkg')
  mkdirSync(excluded, { recursive: true })
  for (let file = 0; file < 200; file++) {
    writeFileSync(join(excluded, `readme-${pad(file, 3)}.md`), '# Excluded heading\n', 'utf8')
  }
  writeFileSync(markerFor(out), `${String(HEADINGS)}\n`, 'utf8')
}
