import { ref } from 'vue'
import { pickerOrigin } from '@/features/palette/state'

/** Whether the Licenses dialog is open. */
export const licensesOpen = ref(false)

/** What had focus when the dialog opened, so closing it can give focus back. */
let openedFrom: HTMLElement | null = null

/**
 * Opens the Licenses dialog. Asking while it is open changes nothing. `from` is the element that
 * asked, which gets the focus back when the dialog closes; without it, the focused element does.
 */
export function openLicenses(from?: HTMLElement | null): void {
  if (licensesOpen.value) return
  openedFrom = from ?? pickerOrigin()
  licensesOpen.value = true
}

export function closeLicenses(): void {
  licensesOpen.value = false
}

/** Where focus goes when the dialog is gone: where it was, when that is still on the page. */
export function focusBeforeLicenses(): HTMLElement | null {
  const back = openedFrom
  openedFrom = null
  return back?.isConnected === true ? back : null
}
