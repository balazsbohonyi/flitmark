<script setup lang="ts">
import { X } from '@lucide/vue'
import { computed, ref, useTemplateRef, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { openThemePreviewTab } from '@/workbench/store'
import ThemeColors from './ThemeColors.vue'
import { closeThemeSheet, currentTheme, themeSheetOpen } from './store'

/**
 * The Sheet that edits the colors of the theme in force: it slides in from the right edge of the
 * Settings tab (it is drawn inside the tab, with no dimming layer, so the theme cards beside it stay
 * clickable). A header with the theme's name, Preview and a close button; a scrolling body with the
 * two options for the editor (the `options` slot), a Filter field and the color groups; a footer with Done. A color is
 * written to the theme's file as it changes, so there is nothing to save. Escape, the close button
 * and Done close it. It follows the theme in force: a click on another theme of the user's makes that
 * the one edited, and a built-in theme (or none) closes it. Loaded with the Settings screen
 * (settings-lazy).
 */

const user = computed(() => currentTheme.value.user)
const filter = ref('')
const body = useTemplateRef<HTMLElement>('body')

// Only a theme of the user's has colors to edit: asked to open on another kind, or left by the
// theme in force changing to one, the Sheet is shut, so it does not wait open for the next one.
watch(
  [user, themeSheetOpen],
  ([now, open]) => {
    if (open && now === null) closeThemeSheet()
  },
  { immediate: true },
)
// A Sheet that opens starts with an empty filter, whichever theme it opened on.
watch(themeSheetOpen, (open) => {
  if (open) filter.value = ''
})

function onOpenAutoFocus(event: Event): void {
  event.preventDefault()
  body.value?.querySelector<HTMLInputElement>('[data-theme-filter]')?.focus()
}

/** The Sheet has no trigger to hand the focus back to: it goes to the card of the theme that was edited. */
function onCloseAutoFocus(event: Event): void {
  event.preventDefault()
  document
    .querySelector<HTMLElement>('[data-theme-in-use="true"] [data-theme-select]')
    ?.focus({ preventScroll: true })
}

function onOpenChange(open: boolean): void {
  if (!open) closeThemeSheet()
}
</script>

<template>
  <Sheet
    :open="themeSheetOpen && user !== null"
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
            {{ user?.label ?? '' }}
          </SheetTitle>
          <SheetDescription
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
            @click="closeThemeSheet()"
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
        <!-- The two options of the editor: the Settings screen draws them, as it draws every setting row. -->
        <slot name="options" />
        <Input
          v-model="filter"
          placeholder="Filter colors"
          aria-label="Filter colors"
          class="mt-4"
          data-theme-filter
        />
        <ThemeColors
          class="mt-4"
          :filter="filter"
        />
      </div>
      <SheetFooter class="shrink-0 flex-row justify-end border-t border-border p-3">
        <Button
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
