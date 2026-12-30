/**
 * The first `#` after a launch (ISC-1800), on the workspace of 10,000 Markdown files and 50,000
 * headings. Phase 1 reads the workspace, saves its headings and is ended by the harness, which then
 * lists the folder in the saved workspace; the measured launches are ordinary starts on a copy.
 *
 * The clock starts the moment the window shows, sooner than anyone can type, and stops when an
 * answer holds every heading. Asks before that (`asks` counts them) are part of the time.
 */
import { windowShown } from '@/lib/lifecycle'
import type { ScenarioContext, ScenarioOutput } from './params'
import { epochNow, sleep } from './support'

/** What `scripts/lib/headingWorkspace.ts` writes, the excluded folder left out. */
const HEADINGS = 50_000
const LIMIT = 50
const TIMEOUT_MS = 30_000

async function build(ctx: ScenarioContext): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  const started = performance.now()
  await perf.grantRoot(ctx.fixture('workspace-headings'))
  await perf.indexIdle()
  await perf.headingsIdle()
  const firstReadMs = performance.now() - started
  await perf.indexFlush()
  await perf.ready(
    JSON.stringify({
      scenario: 'heading-first-query',
      ok: true,
      samples: {},
      values: { firstReadMs },
    }),
  )
  // The harness ends the app now.
  return new Promise<ScenarioOutput>(() => undefined)
}

async function measure(ctx: ScenarioContext): Promise<ScenarioOutput> {
  await windowShown
  const windowShownMs = epochNow()
  const started = performance.now()
  let asks = 0
  let firstAnswerMs = Number.NaN
  let firstTotal = 0
  for (;;) {
    const answer = await ctx.host.workspaceHeadingsQuery('', LIMIT)
    const now = performance.now() - started
    asks += 1
    if (asks === 1) [firstAnswerMs, firstTotal] = [now, answer.total]
    if (answer.total === HEADINGS && !answer.reading) {
      return {
        samples: {},
        values: { allFoundMs: now, firstAnswerMs, firstTotal, asks, windowShownMs },
      }
    }
    if (now > TIMEOUT_MS) throw new Error(`only ${String(answer.total)} headings were found`)
    await sleep(1)
  }
}

export function headingFirstQuery(ctx: ScenarioContext): Promise<ScenarioOutput> {
  return ctx.params.phase === 1 ? build(ctx) : measure(ctx)
}
