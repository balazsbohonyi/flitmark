<script setup lang="ts">
import { moveButtonFocus, showStartingCancel } from '@/components/questionKeys'
import {
  Copy,
  EllipsisVertical,
  FolderOpen,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from '@lucide/vue'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import HoverHint from '@/components/HoverHint.vue'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  createFontPreset,
  deleteFontPreset,
  duplicateFontPreset,
  openFontPresetsFolder,
  renameFontPreset,
  suggestPresetCopyName,
  updateFontPresetFromCurrent,
} from '@/features/fontPresets/manage'
import {
  activeFontPreset,
  allFontPresets,
  fontPresetSlots,
  presetSlotKey,
} from '@/features/fontPresets/store'
import PresetSpecimen from '@/features/settings/PresetSpecimen.vue'
import {
  applyDensity,
  type FontDensity,
  type FontPreset,
  type FontPresetId,
} from '@/lib/fontPresets'
import { settings } from '@/lib/settings'

/**
 * The font presets as a list beside the preview of the active one (P9.1-T38 to T40, P9.3-T5, T12, T15).
 * The left column, 24rem wide, holds a filter and New preset (or the creation form in their place), and
 * a list box as tall as seven rows whatever the count (empty space under fewer), which scrolls past them. A row has two lines: the preset's name, a Built-in
 * badge and an ellipsis menu (Duplicate, Reset overrides, Update from current, inline Rename, Open
 * folder and Delete to Recycle Bin on a preset of the user's); then its fonts, cut short with an
 * ellipsis when they do not fit, and its size. A click or Enter applies it, and the right column, a
 * small card as tall as the left one, shows it. Below 56rem of width the columns stack. Only design
 * tokens are used.
 */
const { modelValue, customized, density } = defineProps<{
  /** The active preset id from `settings.fonts.preset`. */
  modelValue: FontPresetId
  /** True while any individual font or typography metric override is set. */
  customized: boolean
  /** Active typography density (`comfort` or `compact`) for the card size summary. */
  density: FontDensity
}>()

const emit = defineEmits<{
  select: [preset: FontPresetId]
}>()

const filter = ref('')

const activeKey = computed(() => presetSlotKey(modelValue))
const activeIsCustom = computed(() => !activeFontPreset.value.builtIn)

const listEl = useTemplateRef<HTMLElement>('listEl')
const scrolling = ref(false)
let scrollTimer: ReturnType<typeof setTimeout> | undefined
let suppressScroll = false

function onListScroll(): void {
  if (suppressScroll) {
    suppressScroll = false
    return
  }
  scrolling.value = true
  if (scrollTimer !== undefined) clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => {
    scrolling.value = false
    scrollTimer = undefined
  }, 800)
}

function scrollActivePresetIntoView(): void {
  const list = listEl.value
  if (list === null) return
  const activeRow = list.querySelector<HTMLElement>('[data-font-preset-row][data-active="true"]')
  if (activeRow === null) return
  const listRect = list.getBoundingClientRect()
  const rowRect = activeRow.getBoundingClientRect()
  if (listRect.height <= 0 || rowRect.height <= 0) return
  const rowTop = rowRect.top - listRect.top + list.scrollTop
  const rowBottom = rowRect.bottom - listRect.top + list.scrollTop
  let nextTop = list.scrollTop
  if (rowTop < list.scrollTop) {
    nextTop = Math.max(0, rowTop - 8)
  } else if (rowBottom > list.scrollTop + listRect.height) {
    nextTop = Math.max(0, rowBottom - listRect.height + 8)
  }
  if (nextTop !== list.scrollTop) {
    suppressScroll = true
    list.scrollTop = nextTop
    // Chromium fires the scroll event on the next frame; keep suppression active across that frame
    // and fall back cleanly when no scroll event fires (e.g. jsdom).
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          suppressScroll = false
        })
      })
    } else {
      setTimeout(() => {
        suppressScroll = false
      }, 0)
    }
  }
}

onMounted(async () => {
  await nextTick()
  scrollActivePresetIntoView()
})

onBeforeUnmount(() => {
  if (scrollTimer !== undefined) clearTimeout(scrollTimer)
})

const brokenSlots = computed(() => fontPresetSlots.value.filter((slot) => !slot.ok))

const filteredPresets = computed<readonly FontPreset[]>(() => {
  const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return allFontPresets.value
  return allFontPresets.value.filter((preset) => {
    const hay =
      `${preset.label} ${preset.heading.name} ${preset.body.name} ${preset.code.name}`.toLowerCase()
    return words.every((word) => hay.includes(word))
  })
})

const filteredBroken = computed(() => {
  const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return brokenSlots.value
  return brokenSlots.value.filter((slot) => {
    const hay = `${slot.id} ${slot.message}`.toLowerCase()
    return words.every((word) => hay.includes(word))
  })
})

const isActive = (preset: FontPreset): boolean => presetSlotKey(preset.id) === activeKey.value

/** The fonts of a preset as one line: heading, body, code. */
const fontsOf = (preset: FontPreset): string =>
  `${preset.heading.name} · ${preset.body.name} · ${preset.code.name}`

function sizeSummary(preset: FontPreset): string {
  const effective = applyDensity(preset, density)
  return `${String(effective.size)}px / ${String(effective.lineHeight)}`
}

// ---- Focus hand-off from DropdownMenu to inline forms ----
let menuKeepsAway = false

function keepMenuAway(event: Event): void {
  if (!menuKeepsAway) return
  menuKeepsAway = false
  event.preventDefault()
}

async function afterMenuClosed(): Promise<void> {
  await nextTick()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

// ---- Inline New / Duplicate / Save-as-new form ----
type FormMode =
  | { readonly kind: 'new' }
  | { readonly kind: 'save' }
  | { readonly kind: 'duplicate'; readonly ofId: string; readonly ofLabel: string }

const formMode = ref<FormMode | null>(null)
const formName = ref('')
const formFrom = ref('current')
const formError = ref<string | null>(null)
const formEl = useTemplateRef<HTMLFormElement>('formEl')
const busy = ref(false)

async function openForm(mode: FormMode, fromMenu = false): Promise<void> {
  if (fromMenu) menuKeepsAway = true
  formMode.value = mode
  formError.value = null
  formFrom.value = 'current'
  if (mode.kind === 'new') formName.value = ''
  else if (mode.kind === 'save') formName.value = suggestPresetCopyName()
  else formName.value = suggestPresetCopyName(mode.ofId)
  if (fromMenu) await afterMenuClosed()
  else await nextTick()
  const field = formEl.value?.querySelector('input')
  field?.focus()
  field?.select()
}

function closeForm(): void {
  formMode.value = null
  formError.value = null
}

// The active row is kept in view after applying a preset, filtering, creating one (the list grows and
// the form gives its room back) and when the list first fills.
watch([() => modelValue, filter, () => allFontPresets.value.length, formMode], async () => {
  await nextTick()
  scrollActivePresetIntoView()
})

async function submitForm(): Promise<void> {
  const mode = formMode.value
  if (busy.value || mode === null) return
  busy.value = true
  try {
    const result =
      mode.kind === 'duplicate'
        ? await duplicateFontPreset(mode.ofId, formName.value)
        : mode.kind === 'save'
          ? await createFontPreset(formName.value, 'current')
          : await createFontPreset(formName.value, formFrom.value)
    if (result.ok) closeForm()
    else formError.value = result.why
  } finally {
    busy.value = false
  }
}

async function onUpdatePreset(id: string): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    await updateFontPresetFromCurrent(id)
  } finally {
    busy.value = false
  }
}

// ---- Inline Rename on custom card ----
const renamingId = ref<string | null>(null)
const renameText = ref('')
const renameError = ref<string | null>(null)
const renameField = reactive<{ el: HTMLInputElement | null }>({ el: null })

function setRenameField(component: unknown): void {
  renameField.el = (component as { $el?: HTMLInputElement } | null)?.$el ?? null
}

async function startRename(preset: FontPreset): Promise<void> {
  menuKeepsAway = true
  renamingId.value = preset.id
  renameText.value = preset.label
  renameError.value = null
  await afterMenuClosed()
  renameField.el?.focus()
  renameField.el?.select()
}

async function commitRename(preset: FontPreset): Promise<void> {
  if (renamingId.value !== preset.id || busy.value) return
  if (renameText.value.trim() === preset.label) {
    renamingId.value = null
    return
  }
  busy.value = true
  try {
    const done = await renameFontPreset(preset.id, renameText.value)
    if (done.ok) renamingId.value = null
    else renameError.value = done.why
  } finally {
    busy.value = false
  }
}

function cancelRename(): void {
  renamingId.value = null
  renameError.value = null
}

// ---- Delete confirmation dialog ----
const deleting = ref<{ readonly id: string; readonly label: string } | null>(null)
const deleteOpen = ref(false)

function askDelete(id: string, label: string): void {
  // The menu must not take the focus back from the popup, which starts on its Cancel (ISC-862).
  menuKeepsAway = true
  deleting.value = { id, label }
  deleteOpen.value = true
}

async function confirmDelete(): Promise<void> {
  const target = deleting.value
  if (target === null || busy.value) return
  busy.value = true
  try {
    await deleteFontPreset(target.id)
    deleteOpen.value = false
    deleting.value = null
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div
    class="@container"
    data-font-presets
  >
    <div
      class="grid grid-cols-1 gap-4 @[56rem]:min-h-[20rem] @[56rem]:grid-cols-[24rem_minmax(0,1fr)]"
      data-font-presets-layout
    >
      <div
        class="min-w-0"
        data-font-preset-list-column
      >
        <div class="flex h-full min-h-0 flex-col gap-2">
          <div
            v-if="formMode === null"
            class="flex flex-col gap-2"
            data-font-preset-toolbar
          >
            <div class="flex items-center gap-2">
              <div class="relative min-w-0 flex-1">
                <Search
                  class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  v-model="filter"
                  type="search"
                  placeholder="Filter…"
                  aria-label="Filter font presets"
                  :class="filter === '' ? 'pr-2' : 'pr-7'"
                  class="h-8 pl-8 text-xs"
                  data-font-preset-filter
                />
                <button
                  v-if="filter !== ''"
                  type="button"
                  aria-label="Clear preset filter"
                  class="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  @click="filter = ''"
                >
                  <X class="size-3.5" />
                </button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="h-8 shrink-0"
                :disabled="busy"
                data-font-preset-new
                @click="openForm({ kind: 'new' })"
              >
                New preset
              </Button>
            </div>
            <div
              v-if="customized"
              class="flex flex-wrap items-center gap-2"
            >
              <Button
                v-if="activeIsCustom"
                type="button"
                variant="outline"
                size="sm"
                :disabled="busy"
                data-font-preset-update
                @click="onUpdatePreset(activeFontPreset.id)"
              >
                Update preset
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                :disabled="busy"
                data-font-preset-save-new
                @click="openForm({ kind: 'save' })"
              >
                Save as new
              </Button>
            </div>
          </div>

          <form
            v-else
            ref="formEl"
            class="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3 text-card-foreground"
            data-font-preset-form
            @submit.prevent="submitForm"
          >
            <div class="flex flex-wrap items-center gap-2">
              <label class="w-20 shrink-0 text-xs font-medium text-card-foreground">Name</label>
              <Input
                v-model="formName"
                type="text"
                placeholder="e.g. Studio Serif"
                aria-label="Preset name"
                :aria-invalid="formError !== null ? true : undefined"
                class="h-8 min-w-[10rem] flex-1"
                data-font-preset-name-input
                @keydown.esc.prevent="closeForm"
              />
            </div>
            <p
              v-if="formMode.kind === 'duplicate'"
              class="text-xs text-muted-foreground"
            >
              Creates a copy of {{ formMode.ofLabel }}.
            </p>
            <p
              v-else-if="formMode.kind === 'save'"
              class="text-xs text-muted-foreground"
            >
              Saves your current font and size overrides as a new custom preset.
            </p>
            <div
              v-else
              class="flex flex-wrap items-center gap-2"
            >
              <label class="w-20 shrink-0 text-xs font-medium text-card-foreground">
                Start from
              </label>
              <Select v-model="formFrom">
                <SelectTrigger
                  class="h-8 min-w-[10rem] flex-1"
                  aria-label="Start from preset"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="current">Current settings</SelectItem>
                  <SelectItem
                    v-for="preset in allFontPresets"
                    :key="preset.id"
                    :value="preset.id"
                  >
                    {{ preset.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p
              v-if="formError !== null"
              role="alert"
              class="text-xs text-destructive"
              data-font-preset-form-error
            >
              {{ formError }}
            </p>
            <div class="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                @click="closeForm"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                :disabled="busy"
                data-font-preset-form-submit
              >
                {{ formMode.kind === 'new' ? 'Create' : 'Save' }}
              </Button>
            </div>
          </form>

          <div
            ref="listEl"
            role="radiogroup"
            aria-label="Font preset"
            class="flex h-[calc(25rem+2px)] shrink-0 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-card p-2 text-card-foreground"
            :data-scrolling="scrolling ? 'true' : undefined"
            data-font-preset-list
            @scroll="onListScroll"
          >
            <div
              v-for="preset in filteredPresets"
              :key="preset.id"
              role="radio"
              tabindex="0"
              :aria-checked="isActive(preset)"
              :data-font-preset-row="preset.id"
              :data-active="isActive(preset) ? 'true' : undefined"
              :data-customized="isActive(preset) && customized ? 'true' : undefined"
              class="flex shrink-0 cursor-default flex-col justify-center rounded-md px-2.5 text-left text-chrome text-foreground transition-colors focus-visible:ring-2 focus-visible:ring-ring/60"
              :class="[
                renamingId === preset.id ? 'min-h-12 py-1' : 'h-12',
                isActive(preset)
                  ? 'outline-3 outline-offset-2 outline-ring'
                  : 'hover:bg-accent/50 focus-visible:outline-none',
              ]"
              @click="renamingId === preset.id ? undefined : emit('select', preset.id)"
              @keydown.enter.self="emit('select', preset.id)"
              @keydown.space.self.prevent="emit('select', preset.id)"
            >
              <div class="flex min-h-6 shrink-0 items-center gap-1.5">
                <div
                  v-if="renamingId === preset.id"
                  class="flex min-w-0 flex-1 flex-col gap-1"
                  @click.stop
                >
                  <Input
                    :ref="setRenameField"
                    v-model="renameText"
                    type="text"
                    aria-label="Rename preset"
                    :aria-invalid="renameError !== null ? true : undefined"
                    class="h-7 text-xs"
                    data-font-preset-rename-input
                    @keydown.enter.prevent="commitRename(preset)"
                    @keydown.esc.prevent="cancelRename"
                    @blur="commitRename(preset)"
                  />
                  <p
                    v-if="renameError !== null"
                    role="alert"
                    class="text-xs text-destructive"
                    data-font-preset-rename-error
                  >
                    {{ renameError }}
                  </p>
                </div>
                <HoverHint
                  v-else
                  :text="preset.label"
                  when-truncated
                  side="bottom"
                >
                  <span
                    class="min-w-0 truncate font-medium"
                    data-font-preset-label
                  >
                    {{ preset.label }}
                  </span>
                </HoverHint>
                <HoverHint
                  v-if="preset.builtIn && renamingId !== preset.id"
                  text="Built-in"
                >
                  <span
                    class="inline-flex shrink-0 text-muted-foreground"
                    role="img"
                    aria-label="Built-in"
                    data-font-preset-builtin
                  >
                    <Lock class="size-3" />
                  </span>
                </HoverHint>
                <div
                  class="ml-auto flex shrink-0 items-center gap-1"
                  @click.stop
                >
                  <HoverHint
                    v-if="preset.builtIn"
                    text="Duplicate"
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      :aria-label="`Duplicate ${preset.label}`"
                      data-font-preset-duplicate
                      @click.stop="
                        openForm(
                          { kind: 'duplicate', ofId: preset.id, ofLabel: preset.label },
                          true,
                        )
                      "
                    >
                      <Copy class="size-3.5" />
                    </Button>
                  </HoverHint>
                  <DropdownMenu v-else>
                    <DropdownMenuTrigger as-child>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        :aria-label="`${preset.label} preset actions`"
                        data-font-preset-menu
                        @click.stop
                      >
                        <EllipsisVertical class="size-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      class="min-w-44"
                      @close-auto-focus="keepMenuAway"
                    >
                      <DropdownMenuItem
                        v-if="!preset.builtIn && isActive(preset) && customized"
                        data-font-preset-action="update"
                        @select="onUpdatePreset(preset.id)"
                      >
                        <RefreshCw />
                        Update from current
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-font-preset-action="duplicate"
                        @select="
                          openForm(
                            { kind: 'duplicate', ofId: preset.id, ofLabel: preset.label },
                            true,
                          )
                        "
                      >
                        <Copy />
                        Duplicate…
                      </DropdownMenuItem>
                      <template v-if="!preset.builtIn">
                        <DropdownMenuItem
                          data-font-preset-action="rename"
                          @select="startRename(preset)"
                        >
                          <Pencil />
                          Rename…
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          data-font-preset-action="show-folder"
                          @select="openFontPresetsFolder()"
                        >
                          <FolderOpen />
                          Show in folder
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          class="text-destructive focus:text-destructive"
                          data-font-preset-action="delete"
                          @select="askDelete(preset.id, preset.label)"
                        >
                          <Trash2 />
                          Delete
                        </DropdownMenuItem>
                      </template>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              <div
                v-if="renamingId !== preset.id"
                class="flex h-4 shrink-0 items-center justify-between gap-2 text-xs text-muted-foreground"
              >
                <HoverHint
                  :text="fontsOf(preset)"
                  when-truncated
                  side="bottom"
                >
                  <span
                    class="min-w-0 truncate"
                    data-font-preset-fonts
                  >
                    {{ fontsOf(preset) }}
                  </span>
                </HoverHint>
                <span
                  class="shrink-0 tabular-nums"
                  data-font-preset-size
                >
                  {{ sizeSummary(preset) }}
                </span>
              </div>
            </div>

            <div
              v-for="broken in filteredBroken"
              :key="`broken:${broken.id}`"
              class="flex shrink-0 items-center justify-between gap-2 rounded-md border border-destructive/40 px-2 py-1.5"
              :data-font-preset-broken="broken.id"
            >
              <div class="min-w-0">
                <div class="truncate text-chrome font-medium text-foreground">{{ broken.id }}</div>
                <p class="text-xs text-destructive">{{ broken.message }}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="shrink-0"
                @click="askDelete(broken.id, broken.id)"
              >
                Delete
              </Button>
            </div>

            <p
              v-if="filteredPresets.length === 0 && filteredBroken.length === 0"
              class="px-2 py-1.5 text-xs text-muted-foreground"
              data-font-preset-empty
            >
              No font preset matches "{{ filter.trim() }}".
            </p>
          </div>
        </div>
      </div>

      <section
        class="relative h-[26rem] min-w-0 rounded-lg border border-border bg-card text-card-foreground @[56rem]:h-auto"
        :data-font-preset-preview="activeFontPreset.id"
        aria-label="Preview of the active font preset"
      >
        <div class="absolute inset-0 flex flex-col p-3">
          <div class="flex shrink-0 items-center justify-between gap-2">
            <span class="min-w-0 truncate text-sm font-semibold">
              Preset Preview:
              <span data-font-preset-preview-name>{{ activeFontPreset.label }}</span>
            </span>
            <span
              v-if="customized"
              class="shrink-0 rounded-sm border border-primary/50 bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary"
              data-font-preset-state="customized"
            >
              Customized
            </span>
          </div>
          <PresetSpecimen
            :preset="activeFontPreset"
            :density="density"
            :fonts="settings.fonts"
          />
        </div>
      </section>
    </div>

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent
        data-font-preset-delete-dialog
        @open-auto-focus="showStartingCancel"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {{ deleting?.label }}?</AlertDialogTitle>
          <AlertDialogDescription>
            The preset file moves to the Recycle Bin.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter @keydown="moveButtonFocus">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            class="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            data-font-preset-delete-confirm
            @click="confirmDelete"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
