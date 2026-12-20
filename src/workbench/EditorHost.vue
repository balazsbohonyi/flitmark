<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { followerOfTab } from '@/documents/store'
import { settings } from '@/lib/settings'
import { rowsVersion, searchMarksShown } from '@/features/search/store'
import { syncSearchTicks } from '@/features/search/ticks'
import { editorFocusRequest, isEditorFocusHeld } from './focus'
import { followLink } from './linkedScroll'
import { PaneEditor } from './paneEditor'
import { tabRecord } from './store'
import type { TabView } from './tabs'
import ParseProgress from './ParseProgress.vue'
import ViewSwitcher from './ViewSwitcher.vue'

const {
  tabId,
  active,
  view,
  rendered,
  switcherHidden = false,
  onEscape = undefined,
} = defineProps<{
  tabId: string
  active: boolean
  /** The tab's own view: live preview, raw Markdown or reading. */
  view: TabView
  /** The tab shows a file above the size limit and was asked to draw it rendered. */
  rendered: boolean
  /** Another pane is maximized, so this one is kept small: no floating view switcher. */
  switcherHidden?: boolean
  /** Called on Escape after higher-priority editor states and before folder-search marks. */
  onEscape?: () => boolean
}>()
const host = useTemplateRef<HTMLElement>('host')

// The editor is never reactive: editor objects stay out of Vue's reactivity. It stays for the life
// of the pane, and each tab's state is swapped in with `setState`, which keeps a tab switch cheap.
let editor: PaneEditor | undefined
/** How far the parse of a tab that is not drawn yet is, once the wait is long enough to say. */
const progress = ref<number | null>(null)
/** How far the minimap and the scrollbar reach in from the right edge, for the floating switcher. */
const room = ref(0)
/** The minimap's share of `room`, 0 when there is none. */
const minimap = ref(0)
/** Only a Markdown tab has a view to switch; where its switcher is, is `ui.markdownViewSwitcher`. */
const switchable = computed(() => tabRecord(tabId)?.kind === 'markdown')

/** Takes the tab off the link's scrolling when another one is shown here. */
let leaveScroll: (() => void) | undefined

function show(id: string): void {
  const follower = followerOfTab(id)
  if (follower === undefined || host.value === null) return
  editor ??= new PaneEditor(
    host.value,
    (percent) => {
      progress.value = percent
    },
    () => onEscape?.() ?? false,
  )
  editor.watchRoom((right, drawn) => {
    room.value = right
    minimap.value = drawn
  })
  // A tree click shows a file without taking focus away from the tree (ISC-255).
  editor.show(follower, active && !isEditorFocusHeld(), rendered, view)
  syncSearchTicks(id)
  // This tab's scrolling goes to its partner and back, while it is the one shown.
  leaveScroll?.()
  leaveScroll = followLink(id, editor)
}

onMounted(() => {
  show(tabId)
})
watch(
  () => [tabId, rendered] as const,
  ([id]) => {
    show(id)
  },
)
// The folder search's hits in the shown file are marked in it. They follow the list, and show only
// while the Search panel does.
watch([rowsVersion, searchMarksShown], () => {
  syncSearchTicks(tabId)
})
watch(
  () => active,
  (isActive) => {
    if (isActive && !isEditorFocusHeld()) editor?.focus()
  },
)
// Enter or a double click on a file in the tree asks for the caret, even when the tab did not change.
watch(editorFocusRequest, () => {
  if (active) editor?.focus()
})
watch(
  () => view,
  (next) => {
    editor?.setView(next)
  },
)
/**
 * Fallback for Escape when focus is inside the editor host (for example, on the scroller or a
 * rendered control in Reading view) where CodeMirror's `contentDOM` keymap did not receive the
 * key. Leaves events already handled by the editor alone.
 */
function onHostEscape(event: KeyboardEvent): void {
  if (event.defaultPrevented || onEscape === undefined) return
  if (!onEscape()) return
  event.preventDefault()
  event.stopPropagation()
  editor?.focus()
}

onBeforeUnmount(() => {
  leaveScroll?.()
  leaveScroll = undefined
  editor?.destroy()
  editor = undefined
})
</script>

<template>
  <div class="relative h-full min-h-0 w-full min-w-0">
    <div
      ref="host"
      class="h-full min-h-0 w-full min-w-0"
      @keydown.esc="onHostEscape"
    />
    <ViewSwitcher
      v-if="switchable && !switcherHidden && settings.ui.markdownViewSwitcher === 'floating'"
      :tab-id="tabId"
      variant="floating"
      :right="room"
      :minimap="minimap"
    />
    <ParseProgress
      v-if="progress !== null"
      :percent="progress"
    />
  </div>
</template>
