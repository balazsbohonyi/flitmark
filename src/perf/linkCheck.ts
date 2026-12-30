import type { ScenarioContext, ScenarioOutput } from './params'
import { MARKDOWN_FILES } from './backlinksQuery'

/** One note in 100 links to a file that is not there, and one in 100 to a heading that is not. */
const BROKEN = 200
/** Checks per round: with a dozen in all, the p95 would be the slowest one. */
const CHECKS_PER_ROUND = 4
/** Every note has links to it. */
const ORPHANS = 0

/**
 * How long Check Workspace Links takes on a workspace of 10,001 Markdown files and 70,000 links:
 * from the page asking until the answer is back. The indexes are built first and left idle, so
 * nothing changed since the files were read. The first check is dropped and reported on its own.
 *
 * The run fails if a check does not find exactly the broken links the workspace was written with.
 */
export async function linkCheck(ctx: ScenarioContext): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  await perf.grantRoot(ctx.fixture('workspace-links'))
  await perf.indexIdle()
  await perf.headingsIdle()

  const checkMs: number[] = []
  let firstCheckMs = Number.NaN
  const first = Date.now()
  for (let round = 0; round <= ctx.params.rounds * CHECKS_PER_ROUND; round++) {
    const t0 = performance.now()
    const health = await ctx.host.checkWorkspaceLinks([], first + round)
    const took = performance.now() - t0
    if (health === null) throw new Error('the check was stopped')
    if (
      health.scannedFiles !== MARKDOWN_FILES ||
      health.broken.length !== BROKEN ||
      health.orphans.length !== ORPHANS
    ) {
      throw new Error(
        `${String(health.broken.length)} broken links and ${String(health.orphans.length)} orphans in ${String(health.scannedFiles)} files`,
      )
    }
    if (round === 0) firstCheckMs = took
    else checkMs.push(took)
  }
  return { samples: { checkMs }, values: { firstCheckMs, checksTimed: checkMs.length } }
}
