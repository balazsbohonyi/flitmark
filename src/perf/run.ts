import { windowShown } from '@/lib/lifecycle'
import { getHost } from '@/platform'
import { assetScope } from './assetScope'
import { dragAuto, dragByHand } from './dragLab'
import { backlinksQuery } from './backlinksQuery'
import { crashRestore } from './crashRestore'
import { decorationScale } from './decorationScale'
import { findCount } from './findCount'
import { headingFirstQuery } from './headingFirstQuery'
import { headingQuery } from './headingQuery'
import { indexTimes } from './indexTimes'
import { journalCost } from './journalCost'
import { linkCheck } from './linkCheck'
import { quickOpenQuery } from './quickOpenQuery'
import { SIZES_MB } from './params'
import { labByHand } from './lab'
import { open } from './open'
import {
  DEFAULT_PARAMS,
  type PageEnv,
  type PerfParams,
  type PerfReport,
  type ScenarioContext,
  type ScenarioOutput,
} from './params'
import { startup } from './startup'
import { startupLargeSession } from './startupSession'
import { framePresented, measureFrameCadence, snapshotEnv } from './support'
import { tabSwitch } from './tabSwitch'
import { probePreview } from './previewProbe'
import { reveal } from './reveal'
import { scrollStability } from './scrollStability'
import { firstDiagram } from './firstDiagram'
import { settingsOpen } from './settingsOpen'
import { scrollStabilityMath } from './scrollStabilityMath'
import { typing } from './typing'
import { typingBacklinksFollow } from './typingBacklinksFollow'
import { typingDuringIndexing } from './typingDuringIndexing'
import { typingDuringScan } from './typingDuringScan'
import { typingDuringSearch } from './typingDuringSearch'
import { typingFindLarge } from './typingFindLarge'
import { typingFindOpen } from './typingFindOpen'
import { typingLinkedPair } from './typingLinkedPair'
import { typingOutlineOpen } from './typingOutlineOpen'
import { typingMathMermaid } from './typingMathMermaid'
import { typingFootnotes } from './typingFootnotes'
import { typingReferences } from './typingReferences'
import { typingStatus } from './typingStatus'

/** The size-cutoff scenarios: open and type in a generated document of each size, in MB. */
function sizedScenarios(): Record<string, (ctx: ScenarioContext) => Promise<ScenarioOutput>> {
  const out: Record<string, (ctx: ScenarioContext) => Promise<ScenarioOutput>> = {}
  for (const mb of SIZES_MB) {
    const file = `realistic-${String(mb)}mb.md`
    out[`open-${String(mb)}mb`] = (ctx) => open(ctx, file)
    out[`typing-${String(mb)}mb`] = (ctx) => typing(ctx, 'dispatch', file)
  }
  return out
}

const scenarios: Record<string, (ctx: ScenarioContext) => Promise<ScenarioOutput>> = {
  startup,
  'startup-large-session': startupLargeSession,
  'open-1mb': open,
  'tab-switch': tabSwitch,
  'typing-1mb': (ctx) =>
    typing(ctx, 'dispatch', undefined, undefined, { stickyHeadings: true, minimap: true }),
  'typing-1mb-trusted': (ctx) =>
    typing(ctx, 'trusted', undefined, undefined, { stickyHeadings: true, minimap: true }),
  'typing-during-scan': typingDuringScan,
  'typing-during-indexing': (ctx) => typingDuringIndexing(ctx, 'dispatch'),
  'typing-during-indexing-trusted': (ctx) => typingDuringIndexing(ctx, 'trusted'),
  'typing-during-search': (ctx) => typingDuringSearch(ctx, 'dispatch'),
  'typing-during-search-trusted': (ctx) => typingDuringSearch(ctx, 'trusted'),
  'typing-find-open': (ctx) => typingFindOpen(ctx, 'dispatch'),
  'typing-find-open-trusted': (ctx) => typingFindOpen(ctx, 'trusted'),
  'typing-find-3mb': (ctx) => typingFindLarge(ctx, 'dispatch'),
  'find-count': findCount,
  'typing-math-mermaid': (ctx) => typingMathMermaid(ctx, 'dispatch'),
  'typing-math-mermaid-trusted': (ctx) => typingMathMermaid(ctx, 'trusted'),
  'typing-references': (ctx) => typingReferences(ctx, 'dispatch', false),
  'typing-references-trusted': (ctx) => typingReferences(ctx, 'trusted', false),
  'typing-in-definition': (ctx) => typingReferences(ctx, 'dispatch', true),
  'typing-footnotes': (ctx) => typingFootnotes(ctx, 'dispatch', false),
  'typing-footnotes-trusted': (ctx) => typingFootnotes(ctx, 'trusted', false),
  'typing-in-footnote': (ctx) => typingFootnotes(ctx, 'dispatch', true),
  'scroll-stability-math-mermaid': scrollStabilityMath,
  'first-diagram': firstDiagram,
  'settings-open': settingsOpen,
  'typing-status': (ctx) => typingStatus(ctx, 'dispatch'),
  'typing-status-trusted': (ctx) => typingStatus(ctx, 'trusted'),
  'typing-linked-pair': (ctx) => typingLinkedPair(ctx, 'dispatch'),
  'typing-linked-pair-trusted': (ctx) => typingLinkedPair(ctx, 'trusted'),
  'typing-linked-footnotes': (ctx) => typingLinkedPair(ctx, 'dispatch', 'footnotes-1mb.md'),
  'typing-outline-open': (ctx) => typingOutlineOpen(ctx, 'dispatch'),
  'typing-outline-open-trusted': (ctx) => typingOutlineOpen(ctx, 'trusted'),
  'typing-backlinks-follow': (ctx) => typingBacklinksFollow(ctx, 'dispatch'),
  ...sizedScenarios(),
  'crash-restore': crashRestore,
  'index-times': indexTimes,
  'quick-open-query': quickOpenQuery,
  'heading-query': headingQuery,
  'backlinks-query': backlinksQuery,
  'link-check': linkCheck,
  'heading-first-query': headingFirstQuery('heading-first-query'),
  'heading-first-query-links': headingFirstQuery('heading-first-query-links'),
  'journal-cost': journalCost,
  'decorations-scale': decorationScale,
  reveal,
  'scroll-stability': scrollStability,
  'asset-scope': assetScope,
  lab: labByHand,
  'drag-auto': dragAuto,
  'lab-drag': dragByHand,
}

/**
 * Paint timings mean nothing when the window is hidden or throttled, so this checks first.
 * A hidden window pauses animation frames, and the run fails rather than report numbers that lie.
 */
async function checkWindow(): Promise<PageEnv> {
  await windowShown
  await framePresented()
  const env = snapshotEnv()
  if (env.visibility !== 'visible') {
    throw new Error(`the window is ${env.visibility}, so paint timings would be wrong`)
  }
  const rafMeanMs = await measureFrameCadence()
  if (rafMeanMs > 25) {
    throw new Error(`animation frames arrive every ${rafMeanMs.toFixed(1)} ms; expected about 16.7`)
  }
  return snapshotEnv(rafMeanMs)
}

/** Runs the scenario the harness asked for, hands the result back, and lets the app quit. */
export async function runPerf(): Promise<void> {
  const host = await getHost()
  const perf = host.perf
  if (!perf) return
  const config = await perf.config()

  let report: PerfReport
  try {
    const run = scenarios[config.scenario]
    if (!run) throw new Error(`unknown scenario "${config.scenario}"`)
    const overrides = (config.params ? JSON.parse(config.params) : {}) as Partial<PerfParams>
    const ctx: ScenarioContext = {
      host,
      config,
      params: { ...DEFAULT_PARAMS, ...overrides },
      // The big workspaces live in the system temp folder, away from tests/fixtures (which the
      // harness opens as a root) and from the owner's projects: see `scripts/perf.ts`.
      fixture: (name) => {
        const big: Record<string, string | undefined> = {
          'workspace-100k': overrides.bigWorkspace,
          'workspace-headings': overrides.headingWorkspace,
          'workspace-links': overrides.linkWorkspace,
        }
        if (!(name in big)) return `${config.fixturesDir}/generated/${name}`
        const at = big[name]
        if (at === undefined || at === '')
          throw new Error(`the harness did not say where ${name} is`)
        return at
      },
    }
    // The startups time the wait for the window itself, so they are measured before any check, and
    // the first heading search is measured before the check gives Rust a second to get ready.
    const early =
      config.scenario.startsWith('startup') || config.scenario.startsWith('heading-first-query')
    const env = early ? undefined : await checkWindow()
    // crash-restore phase 1 never returns here: it reports through `ready` and waits to be killed.
    const output = await run(ctx)
    if (ctx.params.preview === 1) Object.assign(output.values, probePreview())
    report = { scenario: config.scenario, ok: true, env: env ?? snapshotEnv(), ...output }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    report = {
      scenario: config.scenario,
      ok: false,
      error: message,
      env: snapshotEnv(),
      samples: {},
      values: {},
    }
  }
  await perf.report(JSON.stringify(report))
}
