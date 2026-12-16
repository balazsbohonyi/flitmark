<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { describe } from '@/documents/store'
import { FALLBACK_VIEWPORT_HEIGHT, visibleWindow } from '@/features/tree/model'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { holdShortcuts } from '@/workbench/keyboard'
import { LICENSES, type LicenseRow } from './licenses'
import { closeLicenses, focusBeforeLicenses, licensesOpen } from './state'

/**
 * The open-source software behind mdmate (ISC-1389 to ISC-1391): the rows of `licenses.csv` in a
 * table of two columns, Software (name and version) and License. Only the rows in view exist
 * (about thirty of the several hundred), each one line high, with no borders between cells. A name
 * opens its software's page and a license its license page, both through the host command that
 * opens only the addresses of that file. `rows` is for tests.
 */
const { rows = LICENSES } = defineProps<{ rows?: readonly LicenseRow[] }>()

const ROW_HEIGHT = 28

const scroller = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(FALLBACK_VIEWPORT_HEIGHT)
let observer: ResizeObserver | undefined

/** The list is drawn after the dialog opens, so it is measured when its element appears. */
watch(scroller, (element) => {
  observer?.disconnect()
  observer = undefined
  if (element === null || typeof ResizeObserver === 'undefined') return
  const measure = (): void => {
    // Nothing has a size in a test DOM; keep the fallback there.
    if (element.clientHeight > 0) viewportHeight.value = element.clientHeight
  }
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(element)
})
onScopeDispose(() => observer?.disconnect())

const total = computed(() => rows.length)
const range = computed(() =>
  visibleWindow(scrollTop.value, viewportHeight.value, total.value, ROW_HEIGHT),
)
const shown = computed(() =>
  rows.slice(range.value.start, range.value.end).map((row, offset) => ({
    row,
    index: range.value.start + offset,
    top: (range.value.start + offset) * ROW_HEIGHT,
  })),
)

function onScroll(): void {
  scrollTop.value = scroller.value?.scrollTop ?? 0
}

// No shortcut acts on the app behind the dialog while it is open.
let releaseShortcuts: (() => void) | undefined
watch(
  licensesOpen,
  (open) => {
    releaseShortcuts?.()
    releaseShortcuts = open ? holdShortcuts() : undefined
    if (!open) scrollTop.value = 0
  },
  { immediate: true },
)
onScopeDispose(() => releaseShortcuts?.())

function onOpenChange(open: boolean): void {
  if (!open) closeLicenses()
}

/** Focus goes back to where it was, which Reka cannot know when a palette row opened the dialog. */
function giveFocusBack(event: Event): void {
  const back = focusBeforeLicenses()
  if (back === null) return
  event.preventDefault()
  back.focus({ preventScroll: true })
}

async function openAddress(address: string): Promise<void> {
  try {
    await (await getHost()).openLicenseLink(address)
  } catch (error) {
    reportError(`Could not open ${address}: ${describe(error)}`)
  }
}

const LINK =
  'block min-w-0 cursor-default truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
</script>

<template>
  <Dialog
    :open="licensesOpen"
    @update:open="onOpenChange"
  >
    <DialogContent
      data-licenses-dialog
      class="sm:max-w-2xl"
      @close-auto-focus="giveFocusBack"
    >
      <DialogHeader>
        <DialogTitle>Open-source software</DialogTitle>
        <DialogDescription>
          mdmate is built with these packages, crates, fonts and icons.
        </DialogDescription>
      </DialogHeader>
      <div
        role="table"
        aria-label="Open-source software and its licenses"
        :aria-rowcount="total + 1"
        class="flex min-h-0 flex-col text-[length:var(--text-compact)]"
      >
        <div
          role="row"
          class="grid grid-cols-[minmax(0,1fr)_minmax(0,14rem)] gap-x-4 px-2 pb-1 text-muted-foreground"
          data-licenses-head
        >
          <div role="columnheader">Software</div>
          <div role="columnheader">License</div>
        </div>
        <div
          ref="scroller"
          data-licenses-list
          tabindex="0"
          class="relative h-[min(24rem,55vh)] overflow-x-hidden overflow-y-auto overscroll-none rounded-md bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
          @scroll.passive="onScroll"
        >
          <div
            role="rowgroup"
            class="relative w-full"
            :style="{ height: `${String(total * ROW_HEIGHT)}px` }"
          >
            <div
              v-for="{ row, index, top } in shown"
              :key="index"
              role="row"
              data-licenses-row
              :aria-rowindex="index + 2"
              class="absolute right-0 left-0 grid grid-cols-[minmax(0,1fr)_minmax(0,14rem)] items-center gap-x-4 px-2 hover:bg-accent/50"
              :style="{ top: `${String(top)}px`, height: `${String(ROW_HEIGHT)}px` }"
            >
              <div
                role="cell"
                class="flex min-w-0 items-baseline gap-2"
              >
                <HoverHint
                  :text="row.software"
                  when-truncated
                >
                  <button
                    type="button"
                    data-licenses-software
                    :class="[LINK, 'text-primary']"
                    @click="openAddress(row.softwareUrl)"
                  >
                    {{ row.software }}
                  </button>
                </HoverHint>
                <span
                  v-if="row.version !== ''"
                  class="shrink-0 text-muted-foreground"
                  >{{ row.version }}</span
                >
              </div>
              <div
                role="cell"
                class="min-w-0"
              >
                <HoverHint
                  :text="row.license"
                  when-truncated
                >
                  <button
                    type="button"
                    data-licenses-license
                    :class="[LINK, 'w-full text-primary']"
                    @click="openAddress(row.licenseUrl)"
                  >
                    {{ row.license }}
                  </button>
                </HoverHint>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
