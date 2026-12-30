/**
 * A workspace of 10,000 linked Markdown files for the Backlinks and link check scenarios
 * (`backlinks-query`, `link-check`, `typing-backlinks-follow`, issue #95). Deterministic, like
 * `headingWorkspace.ts`.
 *
 * Layout: `<out>/book-00 .. book-49/part-0 .. part-9/note-000 .. note-019.md`, about 2.5 KB each.
 * A note holds five headings with prose under each, and these links: three to notes beside it, two
 * to notes in other books (one of them to a heading), one to a heading of its own and one to a
 * picture. One note in 20 also links to `hub.md` at the top, which so has 500 links to it. One in
 * 100 has a link to a file that is not there, and one in 100 a link to a heading that is not.
 * 200 linked files under `node_modules` must never be read.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BOOKS = 50
const PARTS = 10
const FILES_PER_PART = 20
const NOTES = BOOKS * PARTS * FILES_PER_PART

/** What a check of this workspace finds, by the rules above. `src/perf/linkCheck.ts` has the same. */
const HUB_EVERY = 20
const BROKEN_EVERY = 100

/** The file that says a complete workspace is already there. It sits beside the tree, not in it. */
const markerFor = (out: string): string => `${out}.complete`

export const isLinkWorkspaceWritten = (out: string): boolean => existsSync(markerFor(out))

const PROSE =
  'The first draft kept every measurement beside the text, so a reader could follow the change ' +
  'from one page to the next without opening another file. Later drafts moved the numbers out.'

const pad = (n: number, width: number): string => String(n).padStart(width, '0')

/** Where note `n` is, from the top of the workspace. */
function noteAt(n: number): { folder: string; name: string } {
  const book = Math.floor(n / (PARTS * FILES_PER_PART))
  const part = Math.floor(n / FILES_PER_PART) % PARTS
  return {
    folder: `book-${pad(book, 2)}/part-${String(part)}`,
    name: `note-${pad(n % FILES_PER_PART, 3)}.md`,
  }
}

function noteText(n: number): string {
  const beside = (step: number): string => {
    const start = n - (n % FILES_PER_PART)
    return noteAt(start + ((n - start + step) % FILES_PER_PART)).name
  }
  const away = (step: number): string => {
    const { folder, name } = noteAt((n + step) % NOTES)
    return `../../${folder}/${name}`
  }
  const lines = [
    `# Note ${String(n)}`,
    '',
    `${PROSE} See [the next one](${beside(1)}) and [another](${beside(7)}).`,
    '',
    '## Background',
    '',
    `${PROSE} It began in [a different book](${away(1009)}), and [the method](${away(4001)}#method) is there.`,
    '',
    '## Method',
    '',
    `${PROSE} ![A picture](../../images/picture-${String(n % 50)}.png)`,
    '',
    '## Results',
    '',
    `- From [the notes beside](<${beside(13)}>), as the [background](#background) says.`,
    '',
    '### Open questions',
    '',
    `${PROSE} ${PROSE}`,
    '',
  ]
  if (n % HUB_EVERY === 0) lines.push('Back to [the overview](../../hub.md).', '')
  if (n % BROKEN_EVERY === 1) lines.push('This one [is gone](gone.md).', '')
  if (n % BROKEN_EVERY === 2) lines.push(`No such [heading](${beside(1)}#nowhere).`, '')
  return lines.join('\n')
}

/** Writes the workspace under `out`. */
export function writeLinkWorkspace(out: string): void {
  for (let n = 0; n < NOTES; n++) {
    const { folder, name } = noteAt(n)
    if (n % FILES_PER_PART === 0) mkdirSync(join(out, folder), { recursive: true })
    writeFileSync(join(out, folder, name), noteText(n), 'utf8')
  }
  mkdirSync(join(out, 'images'), { recursive: true })
  for (let n = 0; n < 50; n++) writeFileSync(join(out, 'images', `picture-${String(n)}.png`), 'x')
  writeFileSync(join(out, 'hub.md'), '# Overview\n\nEvery book starts here.\n', 'utf8')
  const excluded = join(out, 'node_modules', 'pkg')
  mkdirSync(excluded, { recursive: true })
  for (let n = 0; n < 200; n++) {
    writeFileSync(join(excluded, `readme-${pad(n, 3)}.md`), '[hub](../../hub.md)\n', 'utf8')
  }
  writeFileSync(markerFor(out), `${String(NOTES)}\n`, 'utf8')
}
