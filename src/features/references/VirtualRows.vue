<script setup lang="ts" generic="Row">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef } from 'vue'
import { FALLBACK_VIEWPORT_HEIGHT } from '@/features/tree/model'
import { rowsInView, rowTops } from './rowWindow'

/**
 * A scrolling list that draws only the rows on screen. Each row has a fixed height, which may
 * differ from row to row, and a key of its own. What the `after` slot holds follows the last row.
 */
const { rows, heightOf, keyOf } = defineProps<{
  rows: readonly Row[]
  heightOf: (row: Row) => number
  keyOf: (row: Row) => string
}>()

const scroller = useTemplateRef<HTMLElement>('scroller')
const scrollTop = ref(0)
const viewportHeight = ref(FALLBACK_VIEWPORT_HEIGHT)
let observer: ResizeObserver | undefined

onMounted(() => {
  const element = scroller.value
  if (element === null || typeof ResizeObserver === 'undefined') return
  const measure = (): void => {
    // Nothing has a size in a test DOM; keep the fallback there.
    if (element.clientHeight > 0) viewportHeight.value = element.clientHeight
  }
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(element)
})
onBeforeUnmount(() => {
  observer?.disconnect()
})

function onScroll(): void {
  scrollTop.value = scroller.value?.scrollTop ?? 0
}

/**
 * The row with the keyboard focus stays drawn when it is scrolled away, or the focus is lost. So do
 * the rows beside it, or Tab has nothing to go to when it is faster than the scrolling. Two on each
 * side, since the nearest may be a heading that takes no focus.
 */
const KEPT_BESIDE_FOCUS = 2
const focused = shallowRef<{ readonly index: number; readonly key: string } | null>(null)

function onFocusIn(event: FocusEvent): void {
  const element = (event.target as HTMLElement).closest<HTMLElement>('[data-row]')
  const index = Number(element?.dataset.row ?? -1)
  const row = rows[index]
  focused.value = row === undefined ? null : { index, key: keyOf(row) }
}

const tops = computed(() => rowTops(rows.map((row) => heightOf(row))))
const height = computed(() => tops.value[rows.length] ?? 0)

const shown = computed(() => {
  const { start, end } = rowsInView(tops.value, scrollTop.value, viewportHeight.value)
  const inView = Array.from({ length: end - start }, (_, offset) => start + offset)
  const at = focused.value
  const row = at === null ? undefined : rows[at.index]
  const kept =
    at !== null && row !== undefined && keyOf(row) === at.key
      ? Array.from(
          { length: 2 * KEPT_BESIDE_FOCUS + 1 },
          (_, offset) => at.index - KEPT_BESIDE_FOCUS + offset,
        )
      : []
  // In the order of the list, which is the order Tab takes.
  return [
    ...kept.filter((index) => index < start),
    ...inView,
    ...kept.filter((index) => index >= end),
  ].flatMap((index) => {
    const row = rows[index]
    if (row === undefined) return []
    const top = tops.value[index] ?? 0
    return [{ row, index, top, height: (tops.value[index + 1] ?? top) - top }]
  })
})
</script>

<template>
  <div
    ref="scroller"
    class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none"
    @scroll.passive="onScroll"
  >
    <div
      class="relative w-full"
      :style="{ height: `${String(height)}px` }"
      @focusin="onFocusIn"
      @focusout="focused = null"
    >
      <div
        v-for="item in shown"
        :key="keyOf(item.row)"
        :data-row="item.index"
        class="absolute inset-x-0"
        :style="{ top: `${String(item.top)}px`, height: `${String(item.height)}px` }"
      >
        <slot :row="item.row" />
      </div>
    </div>
    <slot name="after" />
  </div>
</template>
