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

/** Each scenario's workspace, and the headings `scripts/lib` writes there, excluded folders left out. */
const WORKSPACES = {
  'heading-first-query': { fixture: 'workspace-headings', headings: 50_000 },
  // The saved file of this one holds 70,000 links too (ISC-1830).
  'heading-first-query-links': { fixture: 'workspace-links', headings: 50_001 },
} as const
type Scenario = keyof typeof WORKSPACES
const LIMIT = 50
const TIMEOUT_MS = 30_000

async function build(ctx: ScenarioContext, scenario: Scenario): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  const started = performance.now()
  await perf.grantRoot(ctx.fixture(WORKSPACES[scenario].fixture))
  await perf.indexIdle()
  await perf.headingsIdle()
  const firstReadMs = performance.now() - started
  await perf.indexFlush()
  await perf.ready(
    JSON.stringify({
      scenario,
      ok: true,
      samples: {},
      values: { firstReadMs },
    }),
  )
  // The harness ends the app now.
  return new Promise<ScenarioOutput>(() => undefined)
}

async function measure(ctx: ScenarioContext, headings: number): Promise<ScenarioOutput> {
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
    if (answer.total === headings && !answer.reading) {
      return {
        samples: {},
        values: { allFoundMs: now, firstAnswerMs, firstTotal, asks, windowShownMs },
      }
    }
    if (now > TIMEOUT_MS) throw new Error(`only ${String(answer.total)} headings were found`)
    await sleep(1)
  }
}

export const headingFirstQuery =
  (scenario: Scenario) =>
  (ctx: ScenarioContext): Promise<ScenarioOutput> =>
    ctx.params.phase === 1 ? build(ctx, scenario) : measure(ctx, WORKSPACES[scenario].headings)
