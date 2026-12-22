import { describe, openPath, reportOpenFailures } from '@/documents/store'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { focusActiveEditor } from '@/workbench/focus'
import { showLaunchedRoot } from './tree/store'

/**
 * Opens what the app was launched with: files in tabs, folders in the sidebar. Rust keeps the paths
 * and grants them; this asks for them and names none.
 */
async function openWaiting(): Promise<void> {
  try {
    const failed: [string, unknown][] = []
    for (const item of await (await getHost()).takeLaunches()) {
      if (item.kind === 'refused') {
        failed.push([item.path, new Error(item.message)])
      } else if (item.kind === 'folder') {
        showLaunchedRoot(item.path)
      } else {
        try {
          await openPath(item.path)
          focusActiveEditor()
        } catch (error) {
          failed.push([item.path, error])
        }
      }
    }
    await reportOpenFailures(failed)
  } catch (error) {
    reportError(`Could not open what Flitmark was started with: ${describe(error)}`)
  }
}

let last: Promise<void> = Promise.resolve()

/** Opens the launches that wait, after any that are still being opened, so tabs keep their order. */
export function openLaunched(): Promise<void> {
  last = last.then(openWaiting)
  return last
}

/** Opens the files of every later launch as it comes. */
export async function watchLaunches(): Promise<void> {
  await (await getHost()).watchLaunches(() => void openLaunched())
}
