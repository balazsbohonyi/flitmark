import { ref } from 'vue'
import { getHost } from '@/platform'
import { pickerOrigin } from '@/features/palette/state'

/** Whether the About dialog is open. */
export const aboutOpen = ref(false)

/** The running version, once the host has said it; null until then and when it cannot say. */
export const aboutVersion = ref<string | null>(null)

/** What had focus when the dialog opened, so closing it can give focus back. */
let openedFrom: HTMLElement | null = null

/**
 * Opens the About dialog. Asking while it is open changes nothing. The version is asked of the host
 * each time, so a dialog that opens before the answer shows the name alone and then the version.
 */
export function openAbout(): void {
  if (aboutOpen.value) return
  openedFrom = pickerOrigin()
  aboutOpen.value = true
  void (async () => {
    try {
      aboutVersion.value = await (await getHost()).appVersion()
    } catch {
      aboutVersion.value = null
    }
  })()
}

export function closeAbout(): void {
  aboutOpen.value = false
}

/** Where focus goes when the dialog is gone: where it was, when that is still on the page. */
export function focusBeforeAbout(): HTMLElement | null {
  const back = openedFrom
  openedFrom = null
  return back?.isConnected === true ? back : null
}
