<script setup lang="ts">
import { Search, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { BUILT_IN_CHOICES } from '@/lib/themes'
import { openThemePreviewTab, settingsTabIsShown } from '@/workbench/store'
import ThemeColors from './ThemeColors.vue'
import { cancelThemeDraft, createFromDraft, setDraftFrom, type StartFrom } from './customize'
import {
  closeThemeSheet,
  currentTheme,
  START_FROM_USER,
  themeChoices,
  themeDraft,
  themeSheetOpen,
  updateThemeDraft,
} from './store'

/**
 * The Sheet that edits the colors of a theme: it slides in from the right edge of the Settings tab
 * (it is drawn inside the tab, with no dimming layer, so the theme cards beside it stay clickable).
 * A header with the theme's name, Preview and a close button; a scrolling body with the two options
 * for the editor (the `options` slot), a Filter field and the color groups; a footer. Two modes:
 * - Edit: the theme in force, a theme of the user's. A color is written to its file as it changes,
 *   so there is nothing to save; the footer has Done. A click on another theme of the user's makes
 *   that the one edited, and a built-in theme (or none) closes the Sheet.
 * - Draft: a new theme or a copy, held in memory and shown on the app. The form (Name, and Start
 *   from for a new theme) sits above the colors; nothing is written until Create theme. Cancel,
 *   Escape and the close button drop the draft and put the theme in force back.
 * Loaded with the Settings screen (settings-lazy).
 */

const user = computed(() => currentTheme.value.user)
const draft = computed(() => themeDraft.value)
const isOpen = computed(() => draft.value !== null || (themeSheetOpen.value && user.value !== null))
const sheetMode = computed<'closed' | 'edit' | 'draft'>(() =>
  !isOpen.value ? 'closed' : draft.value === null ? 'edit' : 'draft',
)
const filter = ref('')
const body = useTemplateRef<HTMLElement>('body')

const title = computed(() => {
  if (draft.value === null) return user.value?.label ?? ''
  return draft.value.kind === 'new' ? 'New theme' : `Duplicate ${draft.value.sourceLabel}`
})

const error = ref<string | null>(null)
const busy = ref(false)

const name = computed({
  get: () => draft.value?.name ?? '',
  set: (value: string) => {
    error.value = null
    updateThemeDraft({ name: value })
  },
})

/** The theme in use first, then every theme by name: the built-in ones, System and the user's. */
const fromChoices = computed<readonly { readonly value: StartFrom; readonly label: string }[]>(
  () => {
    const builtIn = new Set(BUILT_IN_CHOICES.map((choice) => choice.value))
    const themes = themeChoices.value
      .map((choice) => ({
        value: builtIn.has(choice.value) ? choice.value : START_FROM_USER + choice.value,
        label: choice.label,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
    return [{ value: 'current', label: 'The theme in use' }, ...themes]
  },
)
const from = computed({
  get: (): StartFrom => draft.value?.from ?? 'current',
  set: (value: StartFrom) => {
    error.value = null
    setDraftFrom(value)
  },
})

async function create(): Promise<void> {
  if (busy.value || draft.value === null) return
  busy.value = true
  try {
    const made = await createFromDraft()
    if (!made.ok) error.value = made.why
  } finally {
    busy.value = false
  }
}

// Only a theme of the user's has colors to edit: asked to open on another kind, or left by the
// theme in force changing to one, the Sheet is shut, so it does not wait open for the next one.
watch(
  [user, themeSheetOpen],
  ([now, open]) => {
    if (open && now === null) closeThemeSheet()
  },
  { immediate: true },
)
// A Sheet that opens, or turns into a draft or back, starts with an empty Filter and no message.
// Watch a primitive mode computed rather than `[themeSheetOpen, () => draft.value === null]`:
// `themeSheetOpen` is a `shallowRef`, which makes Vue set `forceTrigger` on the multi-source
// watcher so any update to `themeDraft` (such as picking a color) would clear the filter.
watch(sheetMode, () => {
  filter.value = ''
  error.value = null
})
// A draft that starts while the Sheet is already open puts the focus in its Name field.
watch(
  () => draft.value?.kind,
  async (kind) => {
    if (kind === undefined) return
    await nextTick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    focusFirstField()
  },
)

// Closed with the Settings tab, or left for another tab of its pane, a draft goes too: the app must
// not keep colors that nothing saves. A screen that is only built anew (Preview splits the area for
// the Theme preview, a tab is dragged to another pane) keeps the draft and the Sheet: both live in
// the store, and the new screen shows them again.
onBeforeUnmount(() => {
  if (settingsTabIsShown()) return
  cancelThemeDraft()
  closeThemeSheet()
})

function focusFirstField(): void {
  const field = body.value?.querySelector<HTMLInputElement>(
    draft.value === null ? '[data-theme-filter]' : '[data-theme-new-name]',
  )
  field?.focus()
  if (draft.value !== null) field?.select()
}

function onOpenAutoFocus(event: Event): void {
  event.preventDefault()
  focusFirstField()
}

/** The Sheet has no trigger to hand the focus back to: it goes to the card of the theme in use. */
function onCloseAutoFocus(event: Event): void {
  event.preventDefault()
  document
    .querySelector<HTMLElement>('[data-theme-in-use="true"] [data-theme-select]')
    ?.focus({ preventScroll: true })
}

/** Escape, the close button and a click outside end a draft by dropping it, an edit by closing. */
function dismiss(): void {
  if (draft.value !== null) cancelThemeDraft()
  else closeThemeSheet()
}

function onOpenChange(open: boolean): void {
  if (!open) dismiss()
}
</script>

<template>
  <Sheet
    :open="isOpen"
    :modal="false"
    @update:open="onOpenChange"
  >
    <SheetContent
      side="right"
      :portal="false"
      :overlay="false"
      :show-close-button="false"
      class="absolute gap-0 data-[side=right]:w-[27.5rem] data-[side=right]:max-w-full data-[side=right]:sm:max-w-[27.5rem]"
      data-theme-sheet
      :data-theme-sheet-mode="draft === null ? 'edit' : 'draft'"
      @interact-outside.prevent
      @open-auto-focus="onOpenAutoFocus"
      @close-auto-focus="onCloseAutoFocus"
    >
      <SheetHeader class="shrink-0 flex-row items-center gap-2 border-b border-border p-3">
        <div class="min-w-0 flex-1">
          <SheetTitle
            class="truncate text-base"
            data-theme-sheet-title
          >
            {{ title }}
          </SheetTitle>
          <SheetDescription
            v-if="draft !== null"
            class="truncate text-xs text-muted-foreground"
            data-theme-editing
          >
            Nothing is written until you press Create theme
          </SheetDescription>
          <SheetDescription
            v-else
            class="truncate text-xs text-muted-foreground"
            data-theme-editing
          >
            themes/{{ user?.id ?? '' }}.json, written as you change a color
          </SheetDescription>
        </div>
        <HoverHint text="Open a preview of the theme beside Settings">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-theme-preview-open
            @click="openThemePreviewTab()"
          >
            Preview
          </Button>
        </HoverHint>
        <HoverHint text="Close">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            data-theme-sheet-close
            @click="dismiss()"
          >
            <X />
          </Button>
        </HoverHint>
      </SheetHeader>
      <div
        ref="body"
        class="min-h-0 flex-1 overflow-y-auto px-3 pb-4"
        data-theme-sheet-body
      >
        <div
          v-if="draft !== null"
          class="mt-3 grid gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground"
          data-theme-new-form
          :data-theme-form-kind="draft.kind"
        >
          <label class="flex items-center gap-3 text-sm">
            <span class="w-20 shrink-0">Name</span>
            <Input
              v-model="name"
              placeholder="My theme"
              aria-label="New theme name"
              :aria-invalid="error !== null ? true : undefined"
              data-theme-new-name
              @keydown.enter.prevent="create"
            />
          </label>
          <p
            v-if="draft.kind === 'copy'"
            class="text-sm text-muted-foreground"
            data-theme-copy-of
          >
            A copy of {{ draft.sourceLabel }}, with every color as it is now.
          </p>
          <div
            v-else
            class="flex items-center gap-3 text-sm text-foreground"
          >
            <span class="w-20 shrink-0">Start from</span>
            <Select v-model="from">
              <SelectTrigger
                class="min-w-0 flex-1"
                aria-label="Start from"
                data-theme-new-from
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="choice in fromChoices"
                  :key="choice.value"
                  :value="choice.value"
                  :data-theme-new-from-option="choice.value"
                >
                  {{ choice.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p
            v-if="error !== null"
            class="text-sm text-destructive"
            role="alert"
            data-theme-new-error
          >
            {{ error }}
          </p>
        </div>
        <!-- The two options of the editor: the Settings screen draws them, as it draws every setting row. -->
        <slot name="options" />
        <div class="relative mt-4">
          <Search
            class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
            data-theme-filter-icon
          />
          <Input
            v-model="filter"
            placeholder="Filter colors"
            aria-label="Filter colors"
            class="pl-8"
            data-theme-filter
          />
        </div>
        <ThemeColors
          class="mt-4"
          :filter="filter"
        />
      </div>
      <SheetFooter class="shrink-0 flex-row justify-end border-t border-border p-3">
        <template v-if="draft !== null">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-theme-new-cancel
            @click="dismiss()"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            :disabled="busy"
            data-theme-new-create
            @click="create"
          >
            Create theme
          </Button>
        </template>
        <Button
          v-else
          type="button"
          size="sm"
          data-theme-sheet-done
          @click="closeThemeSheet()"
        >
          Done
        </Button>
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
