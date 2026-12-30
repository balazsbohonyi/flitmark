import type { ScenarioContext, ScenarioOutput } from './params'

/** Eight notes of `scripts/lib/linkWorkspace.ts`, with a handful of links to each. */
export const NOTES = [
  'book-00/part-0/note-000.md',
  'book-07/part-3/note-011.md',
  'book-13/part-9/note-019.md',
  'book-21/part-5/note-004.md',
  'book-28/part-0/note-008.md',
  'book-35/part-7/note-015.md',
  'book-42/part-2/note-002.md',
  'book-49/part-9/note-019.md',
] as const
/** The note 500 others link to. */
export const HUB = 'hub.md'
const HUB_LINKS = 500
/** Links to every other note: three from beside it and two from other books. */
const NOTE_LINKS = 5
/** The notes and the hub. */
export const MARKDOWN_FILES = 10_001

/**
 * How long Find File References takes on a workspace of 10,001 Markdown files: from the page asking
 * until the list is back. The indexes are built first and left idle. Every note is asked for once
 * per round (`rounds`), after a first round that is dropped, and the headline is the p95 over all of
 * them. The hub, whose 500 linking files are read for the text of their lines, is timed on its own.
 *
 * The run fails if a list does not hold exactly the links the workspace was written with.
 */
export async function backlinksQuery(ctx: ScenarioContext): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  const root = ctx.fixture('workspace-links')
  await perf.grantRoot(root)
  await perf.indexIdle()
  await perf.headingsIdle()

  const noteMs: number[] = []
  const hubMs: number[] = []
  let firstAskMs = Number.NaN
  let search = Date.now()
  for (let round = 0; round <= ctx.params.rounds; round++) {
    for (const rel of [...NOTES, HUB]) {
      const t0 = performance.now()
      const found = await ctx.host.findReferences(`${root}/${rel}`, [], ++search)
      const took = performance.now() - t0
      if (found === null) throw new Error('the search was stopped')
      if (Number.isNaN(firstAskMs)) firstAskMs = took
      const expected = rel === HUB ? HUB_LINKS : NOTE_LINKS
      if (found.references.length !== expected || found.scanned !== MARKDOWN_FILES) {
        throw new Error(
          `${rel}: ${String(found.references.length)} links in ${String(found.scanned)} files`,
        )
      }
      if (round > 0) (rel === HUB ? hubMs : noteMs).push(took)
    }
  }
  return { samples: { noteMs, hubMs }, values: { firstAskMs, queriesTimed: noteMs.length } }
}
