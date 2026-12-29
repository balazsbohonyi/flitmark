import type { ScenarioContext, ScenarioOutput } from './params'

/** How many results `#` asks for. */
const LIMIT = 50

/**
 * What people type after `#`, on 10,000 Markdown files and 50,000 headings: nothing at all and single
 * letters, which match nearly everything, words, two words, a term that only the path holds, letters
 * in order, and one that matches nothing. Shared with `heading-first-query`.
 */
export const HEADING_QUERIES = [
  '',
  'i',
  'in',
  'install',
  'deploy the',
  'user settings',
  'café',
  'dplyrel',
  'book-42 review',
  'recipe',
  '4999',
  'zzzq',
] as const

/**
 * How long `#` takes to answer on a workspace of 10,000 Markdown files and 50,000 headings: from the
 * page asking until the answer is back. The indexes are built first and left idle. Every query is
 * asked once per round (`rounds`), after a first round that is dropped; the headline is the p95 over
 * every timed ask. The very first ask is reported on its own.
 *
 * The run fails if a query that must match found nothing, if `zzzq` found something, or if a file
 * under an excluded folder was offered.
 */
export async function headingQuery(ctx: ScenarioContext): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  await perf.grantRoot(ctx.fixture('workspace-headings'))
  await perf.indexIdle()
  await perf.headingsIdle()

  const askMs: number[] = []
  let firstAskMs = Number.NaN
  const byQuery = new Map<string, number[]>()
  const totals: Record<string, number> = {}
  for (let round = 0; round <= ctx.params.rounds; round++) {
    for (const query of HEADING_QUERIES) {
      const t0 = performance.now()
      const answer = await ctx.host.workspaceHeadingsQuery(query, LIMIT)
      const took = performance.now() - t0
      if (Number.isNaN(firstAskMs)) firstAskMs = took
      if (answer.items.some((item) => /(^|\/)node_modules\//.test(item.rel)))
        throw new Error(`"${query}" offered a file under an excluded folder`)
      if (round === 0) {
        totals[query] = answer.total
        if ((query === 'zzzq') !== (answer.total === 0))
          throw new Error(`"${query}" matched ${String(answer.total)} headings`)
        continue
      }
      askMs.push(took)
      const list = byQuery.get(query) ?? []
      list.push(took)
      byQuery.set(query, list)
    }
  }
  const medians: Record<string, number> = {}
  for (const [query, list] of byQuery) {
    medians[query] = [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? Number.NaN
  }
  return {
    samples: { askMs },
    values: { firstAskMs, headings: totals[''] ?? Number.NaN, queriesTimed: askMs.length },
    notes: { medianByQueryMs: medians, matchedByQuery: totals },
  }
}
