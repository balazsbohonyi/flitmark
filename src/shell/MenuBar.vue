<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { keepQuestionFocus } from '@/components/questionKeys'
import { Menubar, MenubarContent, MenubarMenu, MenubarTrigger } from '@/components/ui/menubar'
import { focusActiveEditor } from '@/workbench/focus'
import { windowMode } from '@/workbench/windowMode'
import MenuItems from './MenuItems.vue'
import MenuLabel from './MenuLabel.vue'
import { fitCount, MENU_TRIGGER_CLASS, MORE_MENU } from './menuFit'
import { pickByLetter } from './menuKeys'
import type { Menu, SubmenuEntry } from './menuModel'
import {
  hoverIsSettling,
  menuOpen,
  openedInRow,
  openMenuName,
  returnFocus,
  wasOpenedByKey,
} from './menuState'

/**
 * The eight menus, drawn as Reka's menubar: Left and Right move between menus and wrap, hovering
 * another name opens it once one is open, and a letter picks an item. Which menu is open is
 * `openMenuName`, shared with the shortcuts; the title bar decides whether the bar is on screen.
 *
 * The bar fills the room its parent gives it. Menus that do not fit fold into a trailing `…` menu
 * that lists them as submenus in bar order (T53); the rest of the room is the window's drag area.
 */
const { menus } = defineProps<{ menus: readonly Menu[] }>()
const emit = defineEmits<{ select: [id: string] }>()

/** What had the focus when a press began on the bar, before the press moved it. */
let pressedFrom: HTMLElement | null = null

function notePress(): void {
  const active = document.activeElement
  pressedFrom = active instanceof HTMLElement ? active : null
}

/**
 * Reka reports the open menu's name, or nothing once every menu has closed. A menu that opens
 * here, from none, was opened on the bar itself (the visible row): by a press on its name or by a
 * key on it. The button and the shortcuts set the name without this report.
 */
function picked(value: unknown): void {
  const name = typeof value === 'string' ? value : ''
  if (name !== '' && !menuOpen.value) openedInRow(pressedFrom)
  pressedFrom = null
  openMenuName.value = name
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

// --- Overflow (T53) ---

/** The room the bar may use: its own box, which the filler and the parent's layout settle. */
const slot = ref<HTMLElement | null>(null)
/** A hidden copy of every name and of `…`, so a folded name still has a width. */
const ruler = ref<HTMLElement | null>(null)

/** How many names stay in the bar. Every one until a width says otherwise. */
const kept = ref(menus.length)
let available = 0
let widths: number[] = []
let moreWidth = 0

/** Reads the width of each name and of `…` from the ruler: once at the start, and when a font changes. */
function measureNames(): void {
  const cells = ruler.value === null ? [] : [...ruler.value.children]
  const sizes = cells.map((cell) => cell.getBoundingClientRect().width)
  moreWidth = sizes.pop() ?? 0
  widths = sizes
  fit()
}

/** Reads the room the bar has: when the window or its neighbours change size. */
function measureRoom(): void {
  available = slot.value?.clientWidth ?? 0
  fit()
}

function fit(): void {
  kept.value = fitCount(available, widths, moreWidth)
}

let roomWatch: ResizeObserver | undefined
let rulerWatch: ResizeObserver | undefined

onMounted(() => {
  measureNames()
  measureRoom()
  if (typeof ResizeObserver === 'undefined') return
  roomWatch = new ResizeObserver(measureRoom)
  rulerWatch = new ResizeObserver(measureNames)
  if (slot.value !== null) roomWatch.observe(slot.value)
  if (ruler.value !== null) rulerWatch.observe(ruler.value)
})

onBeforeUnmount(() => {
  roomWatch?.disconnect()
  rulerWatch?.disconnect()
})

const shown = computed(() => menus.slice(0, Math.min(kept.value, menus.length)))
const folded = computed(() => menus.slice(shown.value.length))

/** The folded menus as the submenus of `…`, in bar order, with the letters that open them. */
const foldedEntries = computed<SubmenuEntry[]>(() =>
  folded.value.map((menu) => ({
    kind: 'submenu',
    label: menu.label,
    mnemonic: menu.mnemonic,
    items: menu.items,
  })),
)

/** The open menu's name when it sits behind `…`, else empty. */
const foldedOpen = computed(() =>
  folded.value.some((menu) => menu.label === openMenuName.value) ? openMenuName.value : '',
)

/** What Reka is told is open: a folded menu is open inside `…`. */
const modelValue = computed(() => (foldedOpen.value === '' ? openMenuName.value : MORE_MENU))

/**
 * A folded menu was named (Alt+letter) and `…` is open: the same key press that opens a submenu in
 * a dropdown opens that one.
 */
function openFoldedMenu(name: string): void {
  if (openMenuName.value !== name) return
  const row = [...document.querySelectorAll<HTMLElement>('[data-menu-sub]')].find(
    (one) => one.dataset.menuSub === name,
  )
  if (row === undefined) return
  row.focus()
  row.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
  )
}

/**
 * `…` is already open and another folded menu is named: open it now. When `…` was shut, its content
 * does the same once it has taken the focus (`moreOpened`), because taking the focus would close a
 * submenu opened before it.
 */
watch(foldedOpen, (name) => {
  const open = document.querySelector(`[data-menu-trigger="${MORE_MENU}"]`)
  if (name !== '' && open?.getAttribute('aria-expanded') === 'true') {
    void nextTick(() => openFoldedMenu(name))
  }
})

function moreOpened(): void {
  const name = foldedOpen.value
  if (name !== '') setTimeout(() => openFoldedMenu(name), 0)
}
</script>

<template>
  <div
    ref="slot"
    data-menu-slot
    class="relative flex h-full min-w-0 flex-1 overflow-hidden"
  >
    <Menubar
      :model-value="modelValue"
      loop
      data-menu-bar
      class="h-full min-w-0 shrink-0 gap-0 rounded-none border-0 bg-transparent p-0"
      @pointerdown.capture="notePress"
      @keydown.capture="pressedFrom = null"
      @pointerenter.capture="ignoreSettlingHover"
      @pointermove.capture="ignoreSettlingHover"
      @update:model-value="picked"
    >
      <MenubarMenu
        v-for="menu in shown"
        :key="menu.label"
        :value="menu.label"
      >
        <MenubarTrigger
          class="h-full"
          :class="MENU_TRIGGER_CLASS"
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
      <MenubarMenu
        v-if="folded.length > 0"
        :value="MORE_MENU"
      >
        <MenubarTrigger
          class="h-full"
          :class="MENU_TRIGGER_CLASS"
          aria-label="More menus"
          :data-menu-trigger="MORE_MENU"
        >
          {{ MORE_MENU }}
        </MenubarTrigger>
        <MenubarContent
          class="w-max min-w-56"
          :side-offset="0"
          :align-offset="0"
          data-menu-content
          @keydown.capture="pickByLetter($event, foldedEntries)"
          @open-auto-focus="moreOpened"
          @close-auto-focus="closed"
        >
          <MenuItems
            :entries="foldedEntries"
            @select="emit('select', $event)"
          />
        </MenubarContent>
      </MenubarMenu>
    </Menubar>
    <div
      :data-tauri-drag-region="windowMode !== 'normal' ? undefined : ''"
      class="min-w-0 flex-1"
    ></div>
    <!-- Never seen: the width each name takes, folded or not, and the width of `…`. -->
    <div
      ref="ruler"
      aria-hidden="true"
      data-menu-ruler
      class="pointer-events-none invisible absolute top-0 left-0 flex h-0 w-max overflow-hidden"
    >
      <span
        v-for="menu in menus"
        :key="menu.label"
        class="flex shrink-0 items-center"
        :class="MENU_TRIGGER_CLASS"
      >
        <MenuLabel
          :label="menu.label"
          :mnemonic="menu.mnemonic"
        />
      </span>
      <span
        class="flex shrink-0 items-center"
        :class="MENU_TRIGGER_CLASS"
      >
        {{ MORE_MENU }}
      </span>
    </div>
  </div>
</template>
