import { runCommand } from '@/workbench/commands'
import { COMMAND_IDS } from '@/workbench/defaultCommands'
import { closeTabById, settingsTabId } from '@/workbench/store'
import type { ScenarioContext, ScenarioOutput } from './params'
import { framePresented, sleep } from './support'

/** Resolves once the page holds an element that matches `selector`, right after the change that added it. */
function appears(selector: string): Promise<void> {
  return new Promise((resolve) => {
    const watcher = new MutationObserver(check)
    function check(): void {
      if (document.querySelector(selector) === null) return
      watcher.disconnect()
      resolve()
    }
    watcher.observe(document.body, { childList: true, subtree: true })
    check()
  })
}

/** Opens the Settings tab: the time to its first frame, and to the frame with the theme cards in it. */
async function timeOpen(): Promise<{ readonly first: number; readonly full: number }> {
  const start = performance.now()
  const full = appears('[data-theme-grid]').then(framePresented)
  await runCommand(COMMAND_IDS.openSettings)
  await appears('[data-settings-view]')
  const first = await framePresented()
  return { first: first - start, full: (await full) - start }
}

/**
 * ISC-1619: how long the Settings tab takes to show, on Appearance, its heaviest page. The page is a
 * fresh launch with no tab open, so the first open loads the screen's code and builds every
 * component for the first time. It is then closed and opened again, which is what later opens cost.
 */
export async function settingsOpen(ctx: ScenarioContext): Promise<ScenarioOutput> {
  void ctx
  await sleep(500)
  const cold = await timeOpen()
  await sleep(300)

  const againMs: number[] = []
  for (let i = 0; i < 5; i++) {
    const tab = settingsTabId()
    if (tab === undefined) throw new Error('the Settings tab is missing')
    closeTabById(tab)
    await sleep(300)
    if (document.querySelector('[data-settings-view]') !== null)
      throw new Error('the Settings tab did not close')
    againMs.push((await timeOpen()).first)
    await sleep(300)
  }
  return { samples: { againMs }, values: { firstMs: cold.first, fullMs: cold.full } }
}
