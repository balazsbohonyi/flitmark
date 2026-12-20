<script setup lang="ts">
import { Menu } from '@lucide/vue'
import { FIRST_MENU, menuOpen, openedByButton, openMenuName } from './menuState'

/**
 * The menu button: the bar's switch, nothing more. A click shows the bar with File open, as Ctrl+.
 * does, and a click while the bar shows puts it away. It stays at the left, pressed, while the bar
 * is there.
 */

/** What had the focus before the press moved it to this button. */
let pressedFrom: HTMLElement | null = null
/** Whether the bar was showing when the pointer went down: null when no press is under way. */
let openAtPress: boolean | null = null

function remember(): void {
  const active = document.activeElement
  pressedFrom = active instanceof HTMLElement ? active : null
  openAtPress = menuOpen.value
}

/**
 * The menu counts a press outside itself as a click away and closes at once, before this click
 * arrives, so by then the bar is already gone. The state at the press decides: a press on the
 * button while the bar showed puts it away, and must not open it again.
 */
function press(): void {
  const wasOpen = openAtPress ?? menuOpen.value
  openAtPress = null
  if (wasOpen) {
    openMenuName.value = ''
    return
  }
  openedByButton(pressedFrom)
  openMenuName.value = FIRST_MENU
  pressedFrom = null
}
</script>

<template>
  <button
    type="button"
    aria-label="Menu"
    :aria-pressed="menuOpen"
    data-menu-button
    class="flex w-titlebar shrink-0 items-center justify-center text-titlebar-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground"
    @pointerdown.capture="remember"
    @pointerleave="openAtPress = null"
    @click="press"
  >
    <Menu
      class="size-4"
      :stroke-width="1.5"
    />
  </button>
</template>
