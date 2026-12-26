<script setup lang="ts">
import { X } from '@lucide/vue'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import RewriteBanner from '@/features/links/RewriteBanner.vue'
import ReferencesPanel from '@/features/references/ReferencesPanel.vue'
import { closeReferences, hasReferencesContent, referencesState } from '@/features/references/store'
import CopyBanner from '@/features/tree/CopyBanner.vue'
import FileTree from '@/features/tree/FileTree.vue'
import { workspaceRoots } from '@/features/tree/store'
import {
  SIDEBAR_DEFAULT,
  setSidebarMinimum,
  setSidebarWidth,
  sidebarMax,
  sidebarMinimum,
  sidebarPanel,
  sidebarWidth,
  type SidebarPanel,
} from '@/workbench/sidebar'

const PANEL_TITLES: Record<SidebarPanel, string> = {
  folders: 'Folders',
  search: 'Search',
  outline: 'Outline',
  references: 'References',
}

const panelTitle = computed(() => PANEL_TITLES[sidebarPanel.value])

// Search loads the first time it is shown (check-arch: search-lazy), so a window that never searches
// never pays for it.
const SearchPanel = defineAsyncComponent(() => import('@/features/search/SearchPanel.vue'))
// The outline loads the first time it is shown too (check-arch: outline-lazy).
const OutlinePanel = defineAsyncComponent(() => import('@/features/outline/OutlinePanel.vue'))

const frame = ref<HTMLElement | null>(null)
const strip = ref<HTMLElement | null>(null)
// The window's width for the handle's maximum; it follows the window as it is resized.
const windowWidth = ref(window.innerWidth)
const STEP = 16
/** The drag in progress: where the pointer and the edge were when it began. */
let drag: { readonly x: number; readonly width: number } | null = null

const shownWidth = (): number => frame.value?.getBoundingClientRect().width ?? SIDEBAR_DEFAULT

function startDrag(event: PointerEvent): void {
  if (event.button !== 0) return
  drag = { x: event.clientX, width: shownWidth() }
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  // Stops the text selection a drag would start, which also stops the click from focusing the
  // handle; so it takes focus here, and the arrow keys then move it instead of the editor's caret.
  event.preventDefault()
  handle.focus()
}

function moveDrag(event: PointerEvent): void {
  if (drag === null) return
  setSidebarWidth(drag.width + event.clientX - drag.x, window.innerWidth)
}

function endDrag(): void {
  drag = null
}

function resetWidth(): void {
  setSidebarWidth(null, window.innerWidth)
}

/**
 * The width the sidebar header needs: its padding, the title and any heading action buttons at
 * their natural width, the gap between them and the frame's border. `sidebarMinimum` keeps a floor
 * of `SIDEBAR_MIN` (192 px), and grows past it if a large UI font or zoom makes the header wider.
 */
function measure(): void {
  const row = strip.value
  const outer = frame.value
  if (row === null || outer === null) return
  const own = getComputedStyle(row)
  const edge = getComputedStyle(outer)
  const items = [...row.children]
  const widths = items.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0)
  const gaps = (Number.parseFloat(own.columnGap) || 0) * Math.max(0, items.length - 1)
  const padding =
    (Number.parseFloat(own.paddingLeft) || 0) + (Number.parseFloat(own.paddingRight) || 0)
  const borders =
    (Number.parseFloat(edge.borderLeftWidth) || 0) + (Number.parseFloat(edge.borderRightWidth) || 0)
  setSidebarMinimum(padding + widths + gaps + borders)
  for (const item of items) observer?.observe(item)
}

// A tab's width changes with the font and the zoom: the observer sees that, and a resized window
// is read again (it is also when the browser zoom changes).
let observer: ResizeObserver | undefined

function onResize(): void {
  windowWidth.value = window.innerWidth
  measure()
}

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(measure)
  window.addEventListener('resize', onResize)
  measure()
  // A web font that arrives after the first paint changes the widths.
  void document.fonts?.ready.then(measure)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  observer?.disconnect()
  observer = undefined
  setSidebarMinimum(null)
})

// The heading title and actions change when the active panel or References state changes.
watch([sidebarPanel, referencesState], () => {
  void nextTick(measure)
})

function onKeydown(event: KeyboardEvent): void {
  const move = event.key === 'ArrowLeft' ? -STEP : event.key === 'ArrowRight' ? STEP : 0
  if (move === 0) return
  event.preventDefault()
  setSidebarWidth(shownWidth() + move, window.innerWidth)
}
</script>

<template>
  <aside
    ref="frame"
    aria-label="Sidebar"
    class="relative flex w-sidebar max-w-[50vw] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
    :style="{
      minWidth: `${String(sidebarMinimum)}px`,
      ...(sidebarWidth === null ? {} : { width: `${String(sidebarWidth)}px` }),
    }"
  >
    <div
      ref="strip"
      data-sidebar-header
      class="flex h-tabstrip shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3 pt-2.5 text-xs font-medium tracking-wide text-foreground uppercase select-none"
    >
      <span
        data-sidebar-title
        class="shrink-0"
      >
        {{ panelTitle }}
      </span>
      <div
        data-sidebar-actions
        class="flex shrink-0 items-center gap-1"
      >
        <HoverHint
          v-if="sidebarPanel === 'references' && hasReferencesContent"
          text="Close references"
          side="bottom"
        >
          <button
            type="button"
            aria-label="Close references"
            class="flex size-5 cursor-default items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            @click="closeReferences"
          >
            <X
              class="size-3.5"
              :stroke-width="1.5"
            />
          </button>
        </HoverHint>
      </div>
    </div>
    <CopyBanner />
    <RewriteBanner />
    <SearchPanel v-if="sidebarPanel === 'search'" />
    <OutlinePanel v-else-if="sidebarPanel === 'outline'" />
    <ReferencesPanel v-else-if="sidebarPanel === 'references' && hasReferencesContent" />
    <FileTree v-else-if="workspaceRoots.length > 0" />
    <div
      v-else
      class="flex flex-1 items-center justify-center p-4 text-center text-muted-foreground"
    >
      Open a folder to browse its files.
    </div>
    <!-- The edge is the handle, like VS Code's: drag it, press the arrow keys on it, or double click to reset. -->
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      :aria-valuemin="sidebarMinimum"
      :aria-valuemax="sidebarMax(windowWidth)"
      :aria-valuenow="Math.max(sidebarMinimum, sidebarWidth ?? SIDEBAR_DEFAULT)"
      tabindex="0"
      data-sidebar-handle
      class="absolute inset-y-0 -right-0.5 z-10 w-1 cursor-col-resize touch-none outline-none before:pointer-events-none before:absolute before:inset-y-0 before:left-0.5 before:w-px before:bg-handle hover:before:left-0 hover:before:w-1 hover:before:bg-handle-active focus-visible:before:left-0 focus-visible:before:w-1 focus-visible:before:bg-handle-active active:before:left-0 active:before:w-1 active:before:bg-handle-active"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @pointerup="endDrag"
      @pointercancel="endDrag"
      @dblclick="resetWidth"
      @keydown="onKeydown"
    />
  </aside>
</template>
