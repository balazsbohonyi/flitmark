import type { ScenarioContext, ScenarioOutput } from './params'
import { HUB } from './backlinksQuery'
import { sleep } from './support'
import { typing, type TypingMode } from './typing'

/** Links to the hub. */
const LINKS = 500

/**
 * How often the scenario edits the open document. Backlinks waits 400 ms after an edit, so a 700 ms
 * rhythm is someone who types, pauses for a moment and goes on: each pause starts a search, and the
 * next keys land while it runs.
 */
const EDIT_EVERY_MS = 700

/** Edits timed until their list is there. */
const TIMED_EDITS = 20

/**
 * Typing while Backlinks follows the active tab. It is the `typing-1mb` scenario, unchanged (same
 * document, same caret, same keys, measured the same way), with the real References panel mounted
 * beside the editor over a workspace of 10,001 Markdown files. The active tab is the note 500 others
 * link to, opened as a real document, with **Follow active tab** on, and it is edited every 700 ms.
 *
 * The scenario counts the lists that arrived while the keys landed, and how long after an
 * edit that no other follows the list was up to date. A search slower than the pauses gives none: a newer one takes its place
 * before it ends. It fails if nothing was edited or the panel drew no row.
 */
export async function typingBacklinksFollow(
  ctx: ScenarioContext,
  mode: TypingMode,
): Promise<ScenarioOutput> {
  const perf = ctx.host.perf
  if (perf === undefined) throw new Error('this scenario needs the perf bridge')
  const root = ctx.fixture('workspace-links')
  await perf.grantRoot(root)
  await perf.indexIdle()
  await perf.headingsIdle()

  // Loaded now, not at the top: the app loads the panel on first use too.
  const [
    { createApp, h },
    { TooltipProvider },
    { default: ReferencesPanel },
    references,
    docs,
    sidebar,
  ] = await Promise.all([
    import('vue'),
    import('@/components/ui/tooltip'),
    import('@/features/references/ReferencesPanel.vue'),
    import('@/features/references/store'),
    import('@/documents/store'),
    import('@/workbench/sidebar'),
  ])
  const tab = await docs.openPath(`${root}/${HUB}`)
  const follower = docs.followerOfTab(tab)
  if (follower === undefined) throw new Error('the note did not open')

  const column = document.createElement('div')
  column.style.cssText =
    // A flex column, like the sidebar the panel lives in: its root is `flex-1` and needs one.
    'position:fixed;top:0;right:0;bottom:0;width:320px;z-index:5;overflow:hidden;display:flex;flex-direction:column;background:var(--color-sidebar)'
  document.body.append(column)
  const app = createApp({
    render: () => h(TooltipProvider, { delayDuration: 0 }, () => h(ReferencesPanel)),
  })
  app.mount(column)

  // The answers are counted where they arrive: one that changes nothing is not shown again.
  let finished = 0
  let lastAnswer = Number.NaN
  const real = ctx.host.findReferences.bind(ctx.host)
  ctx.host.findReferences = async (path, buffers, search) => {
    const found = await real(path, buffers, search)
    if (found !== null) {
      finished += 1
      lastAnswer = performance.now()
    }
    return found
  }
  sidebar.showSidebar('references')
  references.setFollowActiveTab(true)
  const stopFollowing = references.watchLiveBacklinks()

  const until = async (done: () => boolean, what: string): Promise<void> => {
    const deadline = performance.now() + 60_000
    while (!done()) {
      if (performance.now() > deadline) throw new Error(what)
      await sleep(5)
    }
  }
  await until(() => finished > 0, 'Backlinks never listed the note')
  const listed = (): number => {
    const state = references.referencesState.value
    return state?.phase === 'done' ? state.found.references.length : 0
  }
  if (listed() !== LINKS) throw new Error(`${String(listed())} links to the note`)

  let running = true
  let edits = 0
  let rowsSeen = 0
  let lastEdit = performance.now()
  const edit = (): void => {
    follower.dispatch({ changes: { from: follower.state.doc.length, insert: ' ' } })
    lastEdit = performance.now()
    edits += 1
  }
  const editing = (async () => {
    while (running) {
      await sleep(EDIT_EVERY_MS)
      if (running) edit()
    }
  })()
  const looking = (async () => {
    while (running) {
      rowsSeen = Math.max(rowsSeen, column.querySelectorAll('[data-reference]').length)
      await sleep(200)
    }
  })()

  finished = 0
  let out: ScenarioOutput
  let searchesDuringKeys: number
  const editToListMs: number[] = []
  try {
    out = await typing(ctx, mode)
    searchesDuringKeys = finished
    running = false
    await Promise.all([editing, looking])
    // From an edit nothing follows until the list is that of the text as it is now.
    for (let n = 0; n < TIMED_EDITS; n++) {
      edit()
      await until(() => lastAnswer > lastEdit + references.LIVE_BACKLINKS_DEBOUNCE_MS, 'no answer')
      editToListMs.push(lastAnswer - lastEdit)
    }
  } finally {
    running = false
    stopFollowing()
    references.setFollowActiveTab(false)
    ctx.host.findReferences = real
    app.unmount()
    column.remove()
  }
  if (edits === 0) throw new Error('nothing was edited while the keys were typed')
  if (rowsSeen === 0) throw new Error('the panel never drew a row; nothing was measured')
  return {
    samples: { ...out.samples, editToListMs },
    values: {
      ...out.values,
      editsDuringKeys: edits,
      searchesDuringKeys,
      referenceRowsDrawn: rowsSeen,
    },
  }
}
