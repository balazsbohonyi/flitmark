<script setup lang="ts">
import { CodeXml, Glasses, Pencil } from '@lucide/vue'
import { computed } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { shortcutLabel } from './commands'
import { COMMAND_IDS } from './defaultCommands'
import { detectPlatform } from './keybinding'
import { openLinkedView } from './linkedScroll'
import { beforeReadingOf } from './store'
import { isLinked } from './tabLinks'
import type { TabView } from './tabs'
import { pickView, SWITCHER_VIEWS, switcherView, viewIconHint, viewKeyFor } from './viewMode'

/**
 * The three views of a Markdown tab as three icons: source (code), live (pencil) and reading (glasses)
 * (code). A click puts this tab in the view; a Ctrl+click opens the view to the right, or puts the
 * linked partner in it (ISC-1334 to ISC-1336). Two places, by `variant`:
 *
 * - `tabStrip`: all three icons always, with no chrome, in the tab strip of the pane before `+`.
 * - `floating`: a rounded pill over the top right of the content that shows the current view's icon
 *   and opens to the other two, growing to the left, while the pointer or the focus is in it. With
 *   a minimap its centre is on the minimap's left edge, so half of it covers the minimap; with none
 *   it stands a few pixels from the scrollbar. It is laid over the editor and takes no room.
 */
const {
  tabId,
  variant,
  right = 0,
  minimap = 0,
} = defineProps<{
  tabId: string
  variant: 'tabStrip' | 'floating'
  /** Floating: how far from the right edge the minimap and the scrollbar reach in, in CSS pixels. */
  right?: number
  /** Floating: the minimap's share of `right`, 0 when there is none. */
  minimap?: number
}>()

/** The height and, collapsed, the width of the floating pill, in CSS pixels. */
const SIZE = 28
/** The room between the floating pill and the scrollbar when there is no minimap to cover. */
const GAP = 8

const ICONS = { live: Pencil, reading: Glasses, source: CodeXml } as const
const LABELS: Readonly<Record<TabView, string>> = {
  live: 'Edit in live preview',
  reading: 'Read this file',
  source: 'Edit the source',
}
const KEY_COMMANDS = {
  reading: COMMAND_IDS.toggleReadingView,
  raw: COMMAND_IDS.toggleRawSource,
} as const

const platform = detectPlatform()
const current = computed(() => switcherView(tabId))
const linked = computed(() => isLinked(tabId))
const offset = computed(() => (minimap > 0 ? right - SIZE / 2 : right + GAP))

/** The hint of one icon, with the key read from the current bindings. */
function hintOf(view: TabView): string {
  const key = viewKeyFor(current.value, beforeReadingOf(tabId), view)
  const label = key === null ? undefined : shortcutLabel(KEY_COMMANDS[key], platform)
  return viewIconHint(view, view === current.value, label, linked.value)
}

function press(view: TabView, event: MouseEvent): void {
  // Ctrl+click is the other action of an icon: open the view to the right, or put the partner in it.
  if (event.ctrlKey || event.metaKey) openLinkedView(tabId, view)
  else pickView(tabId, view)
}

/** The colors are chosen apart: two text colors on one element would be settled by the style sheet's order. */
const stripButton =
  'flex size-6 items-center justify-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
const STRIP_CURRENT = 'text-tab-foreground'
const STRIP_OTHER = 'text-tab-foreground/50 hover:text-foreground'

/**
 * A button of the pill. The one that is not current folds away until the pill is hovered or has the
 * focus; every button but the first has a separator on its left then.
 */
function pillButton(view: TabView): string {
  const shared =
    'flex h-full w-7 shrink-0 items-center justify-center overflow-hidden border-tab-separator transition-[max-width,opacity,border-width] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none motion-reduce:transition-none'
  const separator =
    view === SWITCHER_VIEWS[0]
      ? ''
      : 'group-hover/switcher:border-l group-focus-within/switcher:border-l'
  const open = `group-hover/switcher:max-w-7 group-hover/switcher:opacity-100 group-focus-within/switcher:max-w-7 group-focus-within/switcher:opacity-100 ${separator}`
  return view === current.value
    ? `${shared} max-w-7 text-tab-foreground ${open}`
    : `${shared} max-w-0 text-tab-foreground/50 opacity-0 hover:text-foreground ${open}`
}
</script>

<template>
  <div
    v-if="variant === 'tabStrip'"
    role="group"
    aria-label="Markdown view"
    data-view-switcher="tabStrip"
    class="flex items-center"
  >
    <HoverHint
      v-for="view in SWITCHER_VIEWS"
      :key="view"
      :text="hintOf(view)"
      side="bottom"
    >
      <button
        type="button"
        :data-view-icon="view"
        :aria-label="LABELS[view]"
        :aria-pressed="view === current"
        tabindex="-1"
        :class="[stripButton, view === current ? STRIP_CURRENT : STRIP_OTHER]"
        @mousedown.prevent
        @click="press(view, $event)"
      >
        <component
          :is="ICONS[view]"
          class="size-4"
        />
      </button>
    </HoverHint>
    <span
      data-view-separator
      aria-hidden="true"
      class="mx-1 h-4 w-px bg-tab-separator"
    />
  </div>
  <div
    v-else
    role="group"
    aria-label="Markdown view"
    data-view-switcher="floating"
    class="group/switcher absolute top-1.5 z-10 flex h-7 items-center overflow-hidden rounded-[min(var(--radius-md),10px)] border border-handle bg-tabstrip text-tab-foreground"
    :style="{ right: `${String(offset)}px` }"
  >
    <HoverHint
      v-for="view in SWITCHER_VIEWS"
      :key="view"
      :text="hintOf(view)"
      side="bottom"
    >
      <button
        type="button"
        :data-view-icon="view"
        :aria-label="LABELS[view]"
        :aria-pressed="view === current"
        :class="pillButton(view)"
        @mousedown.prevent
        @click="press(view, $event)"
      >
        <component
          :is="ICONS[view]"
          class="size-4"
        />
      </button>
    </HoverHint>
  </div>
</template>
