<script setup lang="ts">
import { keepQuestionFocus } from '@/components/questionKeys'
import { Menubar, MenubarContent, MenubarMenu, MenubarTrigger } from '@/components/ui/menubar'
import { focusActiveEditor } from '@/workbench/focus'
import MenuItems from './MenuItems.vue'
import MenuLabel from './MenuLabel.vue'
import { pickByLetter } from './menuKeys'
import type { Menu } from './menuModel'
import { hoverIsSettling, menuOpen, openMenuName, returnFocus, wasOpenedByKey } from './menuState'

/**
 * The eight menus, drawn as Reka's menubar: Left and Right move between menus and wrap, hovering
 * another name opens it once one is open, and a letter picks an item. Which menu is open is
 * `openMenuName`, shared with the shortcuts; the title bar decides whether the bar is on screen.
 */
defineProps<{ menus: readonly Menu[] }>()
const emit = defineEmits<{ select: [id: string] }>()

/** Reka reports the open menu's name, or nothing once every menu has closed. */
function picked(value: unknown): void {
  openMenuName.value = typeof value === 'string' ? value : ''
}

/** Keeps a stationary pointer from picking the menu under it just after a key opened the bar. */
function ignoreSettlingHover(event: Event): void {
  if (hoverIsSettling()) event.stopPropagation()
}

/** True when nothing but the menu itself holds the focus, so the closed menu has to place it. */
function focusIsFree(): boolean {
  const active = document.activeElement
  if (active === null || active === document.body) return true
  return active.closest('[data-menu-bar], [data-menu-content], [data-menu-button]') !== null
}

/**
 * The menu does not give the focus back to its name, which is about to leave the title bar. After a
 * key opened it, the focus goes back to what had it (ISC-1041); after the mouse, to the editor.
 * Whatever a command took meanwhile (a question bar, a picker, a dialog) keeps it.
 */
function closed(event: Event): void {
  keepQuestionFocus(event)
  const kept = event.defaultPrevented
  event.preventDefault()
  if (kept) return
  setTimeout(() => {
    // Moving from one menu to the next closes the first as well; only a bar that is gone places it.
    if (menuOpen.value || !focusIsFree()) return
    if (wasOpenedByKey()) returnFocus()
    else focusActiveEditor()
  }, 0)
}
</script>

<template>
  <Menubar
    :model-value="openMenuName"
    loop
    data-menu-bar
    class="h-full min-w-0 gap-0 rounded-none border-0 bg-transparent p-0"
    @pointerenter.capture="ignoreSettlingHover"
    @pointermove.capture="ignoreSettlingHover"
    @update:model-value="picked"
  >
    <MenubarMenu
      v-for="menu in menus"
      :key="menu.label"
      :value="menu.label"
    >
      <MenubarTrigger
        class="h-full rounded-none px-2.5 py-0 text-[length:var(--text-chrome)] font-normal text-titlebar-foreground"
        :data-menu-trigger="menu.label"
      >
        <MenuLabel
          :label="menu.label"
          :mnemonic="menu.mnemonic"
        />
      </MenubarTrigger>
      <MenubarContent
        class="w-max min-w-56"
        :side-offset="0"
        :align-offset="0"
        data-menu-content
        @keydown.capture="pickByLetter($event, menu.items)"
        @close-auto-focus="closed"
      >
        <MenuItems
          :entries="menu.items"
          @select="emit('select', $event)"
        />
      </MenubarContent>
    </MenubarMenu>
  </Menubar>
</template>
