<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { describe } from '@/documents/store'
import { FALLBACK_VIEWPORT_HEIGHT, visibleWindow } from '@/features/tree/model'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { holdShortcuts } from '@/workbench/keyboard'
import { LICENSES, type LicenseRow } from './licenses'
import { closeLicenses, focusBeforeLicenses, licensesOpen } from './state'

/**
 * The open-source software behind Flitmark (ISC-1389 to ISC-1391): the rows of `licenses.csv` in a
 * table of two columns, Software (name and version) and License. Only the rows in view exist
 * (about thirty of the several hundred), each one line high, with no borders between cells. A name
 * opens its software's page and a license its license page, both through the host command that
 * opens only the addresses of that file. A Filter field above the table keeps the rows whose name,
 * version or license holds the typed words (any case); the order stays alphabetical. A Close button
 * sits at the bottom right. Nothing in the dialog draws a focus ring (owner request). `rows` is for tests.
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

const query = ref('')
const filtered = computed(() => {
  const words = query.value
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== '')
  if (words.length === 0) return rows
  return rows.filter((row) => {
    const text = `${row.software} ${row.version} ${row.license}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
})

/** A new filter shows its rows from the top. */
watch(query, async () => {
  scrollTop.value = 0
  await nextTick()
  if (scroller.value !== null) scroller.value.scrollTop = 0
})

const total = computed(() => filtered.value.length)
const range = computed(() =>
  visibleWindow(scrollTop.value, viewportHeight.value, total.value, ROW_HEIGHT),
)
const shown = computed(() =>
  filtered.value.slice(range.value.start, range.value.end).map((row, offset) => ({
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
    if (!open) {
      scrollTop.value = 0
      query.value = ''
    }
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
  'block min-w-0 cursor-default truncate rounded-sm text-left outline-none hover:underline'
</script>

<template>
  <Dialog
    :open="licensesOpen"
    @update:open="onOpenChange"
  >
    <DialogContent
      data-licenses-dialog
      class="sm:max-w-2xl"
      :show-close-button="false"
      @close-auto-focus="giveFocusBack"
    >
      <DialogHeader>
        <DialogTitle>Open-source software</DialogTitle>
        <DialogDescription>
          Flitmark is built with these packages, crates, fonts and icons.
        </DialogDescription>
      </DialogHeader>
      <div class="relative">
        <Search
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model="query"
          type="search"
          placeholder="Filter"
          aria-label="Filter the list"
          class="pr-7 pl-8 focus-visible:border-input focus-visible:ring-0"
          data-licenses-filter
        />
        <button
          v-if="query !== ''"
          type="button"
          aria-label="Clear the filter"
          class="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground"
          data-licenses-filter-clear
          @click="query = ''"
        >
          <X class="size-3.5" />
        </button>
      </div>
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
          class="relative h-[min(24rem,55vh)] overflow-x-hidden overflow-y-auto overscroll-none rounded-md bg-background outline-none"
          @scroll.passive="onScroll"
        >
          <p
            v-if="total === 0"
            data-licenses-empty
            class="px-2 py-1.5 text-muted-foreground"
          >
            Nothing matches "{{ query }}".
          </p>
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
      <DialogFooter>
        <DialogClose as-child>
          <Button
            variant="outline"
            class="focus-visible:border-border focus-visible:ring-0"
            data-licenses-close
          >
            Close
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
