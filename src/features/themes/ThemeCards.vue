<script setup lang="ts">
import { moveButtonFocus, showStartingCancel } from '@/components/questionKeys'
import { Copy, Ellipsis } from '@lucide/vue'
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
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
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { requestSettingChange } from '@/features/settings/store'
import ThemeCardArt from './ThemeCardArt.vue'
import { BUILT_IN_IDS, BUILT_IN_THEMES } from '@/lib/builtinThemes'
import { settings } from '@/lib/settings'
import { effectiveTokens, slotKey, SYSTEM_THEME } from '@/lib/themes'
import {
  copyTheme,
  createTheme,
  deleteTheme,
  editTheme,
  openThemesFolder,
  renameTheme,
  suggestCopyName,
  type StartFrom,
} from './customize'
import ChoiceGroup from '@/components/ChoiceGroup.vue'
import { closeThemeForm, openThemeForm, themeForm, themeSlots } from './store'

/**
 * Every theme there is, as a grid of cards: the built-in ones first, then the user's own by name. A
 * card draws a small app in the theme's colors (`ThemeCardArt`) over a footer with its name. A click
 * or Enter on the picture uses the theme. A built-in or System card has a copy icon to Duplicate it;
 * a card of the user's has a menu: Edit colors, Duplicate, Rename, Delete and Show in folder. New theme
 * and Duplicate ask for a name in one form. Loaded with the Settings screen (settings-lazy).
 */

defineProps<{
  /** Why the theme setting is not in force as written (a missing or refused theme), if it is not. */
  problem: string | null
}>()

interface Row {
  /** What the theme setting holds to select it. */
  readonly id: string
  readonly label: string
  readonly kind: 'builtin' | 'system' | 'user' | 'broken'
  /** What is wrong with the file, for a theme that cannot be used. */
  readonly problem: string | null
  /** The colors the card is drawn in: one set, or Light and Dark for System. */
  readonly colors: ReadonlyMap<string, string> | null
  readonly light: ReadonlyMap<string, string> | null
}

const tokensOf = (palette: keyof typeof BUILT_IN_THEMES): Map<string, string> =>
  effectiveTokens({ palette, overrides: new Map() })

const rows = computed<readonly Row[]>(() => {
  const list: Row[] = BUILT_IN_IDS.map((id) => ({
    id,
    label: BUILT_IN_THEMES[id].label,
    kind: 'builtin' as const,
    problem: null,
    colors: tokensOf(id),
    light: null,
  }))
  list.push({
    id: SYSTEM_THEME,
    label: 'System',
    kind: 'system',
    problem: null,
    // System follows the operating system: Light on the left of the card and Dark on the right.
    colors: tokensOf('dark'),
    light: tokensOf('light'),
  })
  const own: Row[] = []
  for (const slot of themeSlots.value) {
    if (slot.ok) {
      const { id, label, base, colors } = slot.theme
      own.push({
        id,
        label,
        kind: 'user',
        problem: null,
        colors: effectiveTokens({ palette: base, overrides: colors }),
        light: null,
      })
    } else {
      own.push({
        id: slot.id,
        label: slot.id,
        kind: 'broken',
        problem: slot.message,
        colors: null,
        light: null,
      })
    }
  }
  own.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }))
  return [...list, ...own]
})

const inUse = (row: Row): boolean => slotKey(settings.theme) === slotKey(row.id)

/**
 * True while an item that opens a field or a popup (Rename, Duplicate, Delete) is being handled:
 * what opens takes the focus, so the menu must not hand it back to its button as it closes. Any
 * other item leaves the focus where a closing menu puts it, on the button.
 */
let menuKeepsAway = false

function renameFromMenu(row: Row): void {
  menuKeepsAway = true
  void startRename(row)
}

function duplicateFromMenu(row: Row): void {
  menuKeepsAway = true
  openThemeForm({ kind: 'copy', of: row.id })
}

/** The copy icon of a built-in card has no menu to hand the focus back from. */
function duplicate(row: Row): void {
  openThemeForm({ kind: 'copy', of: row.id })
}

function showInFolder(): void {
  void openThemesFolder()
}

function keepMenuAway(event: Event): void {
  if (!menuKeepsAway) return
  menuKeepsAway = false
  event.preventDefault()
}

/**
 * Resolves once the menu an action came from has closed. An open menu keeps the focus inside it, so
 * a field that takes the focus before then is refused it.
 */
async function afterMenuClosed(): Promise<void> {
  await nextTick()
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

// ---- The name form: New theme, and a copy of a theme ----
const FROM_CHOICES: readonly { readonly value: StartFrom; readonly label: string }[] = [
  ...BUILT_IN_IDS.map((id) => ({ value: id, label: BUILT_IN_THEMES[id].label })),
  { value: 'current', label: 'The theme in use' },
]
const formEl = useTemplateRef<HTMLFormElement>('formEl')
const newName = ref('')
const newFrom = ref<StartFrom>('dark')
const newError = ref<string | null>(null)
const busy = ref(false)

/** The theme a copy is made of, for the form to name. */
const copyOfRow = computed<Row | undefined>(() => {
  const request = themeForm.value
  if (request?.kind !== 'copy') return undefined
  const key = slotKey(request.of ?? settings.theme)
  return rows.value.find((row) => slotKey(row.id) === key)
})

// A form that opens, or opens for another theme, starts clean with the name selected.
watch(themeForm, async (request) => {
  if (request === null) return
  newError.value = null
  newFrom.value = 'dark'
  newName.value = request.kind === 'copy' ? suggestCopyName(request.of) : ''
  await afterMenuClosed()
  const field = formEl.value?.querySelector('input')
  field?.focus()
  field?.select()
})

async function create(): Promise<void> {
  const request = themeForm.value
  if (busy.value || request === null) return
  busy.value = true
  try {
    const made =
      request.kind === 'copy'
        ? await copyTheme(request.of, newName.value)
        : await createTheme(newName.value, newFrom.value)
    if (made.ok) closeThemeForm()
    else newError.value = made.why
  } finally {
    busy.value = false
  }
}

// ---- Rename ----
const renaming = ref<string | null>(null)
const renameText = ref('')
const renameError = ref<string | null>(null)
const renameField = reactive<{ el: HTMLInputElement | null }>({ el: null })

async function startRename(row: Row): Promise<void> {
  renaming.value = row.id
  renameText.value = row.label
  renameError.value = null
  await afterMenuClosed()
  renameField.el?.focus()
  renameField.el?.select()
}

async function commitRename(row: Row): Promise<void> {
  if (renaming.value !== row.id || busy.value) return
  if (renameText.value.trim() === row.label) {
    renaming.value = null
    return
  }
  busy.value = true
  try {
    const done = await renameTheme(row.id, renameText.value)
    if (done.ok) renaming.value = null
    else renameError.value = done.why
  } finally {
    busy.value = false
  }
}

function cancelRename(): void {
  renaming.value = null
  renameError.value = null
}

function setRenameField(component: unknown): void {
  renameField.el = (component as { $el?: HTMLInputElement } | null)?.$el ?? null
}

// ---- Delete ----
/** The row the question is about; kept while the dialog closes, so Delete can still read it. */
const deleting = ref<Row | null>(null)
const deleteOpen = ref(false)

function askDelete(row: Row): void {
  // The menu must not take the focus back from the popup, which starts on its Cancel (ISC-862).
  menuKeepsAway = true
  deleting.value = row
  deleteOpen.value = true
}

async function confirmDelete(): Promise<void> {
  const row = deleting.value
  if (row !== null) await deleteTheme(row.id)
}

const select = (row: Row): void => {
  void requestSettingChange('theme', row.id)
}
</script>

<template>
  <section
    aria-label="Themes"
    class="@container"
    data-theme-list
  >
    <div class="mt-2 flex flex-wrap items-center gap-3">
      <p class="min-w-0 flex-1 basis-56 text-chrome text-muted-foreground">
        Select a theme to use it, or make your own: a new theme starts from a palette you pick, and
        its colors are yours to change below.
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-theme-new
        @click="openThemeForm({ kind: 'new' })"
      >
        New theme
      </Button>
    </div>

    <p
      v-if="problem !== null"
      class="mt-2 text-sm text-destructive"
      role="alert"
      data-theme-problem
    >
      {{ problem }}
    </p>

    <div
      class="mt-3 grid grid-cols-1 gap-3 @[20rem]:grid-cols-2 @[34rem]:grid-cols-3"
      role="radiogroup"
      aria-label="Themes"
      data-theme-grid
    >
      <div
        v-for="row in rows"
        :key="row.id"
        class="relative flex flex-col overflow-hidden rounded-lg border bg-card text-card-foreground"
        :class="inUse(row) ? 'border-ring ring-2 ring-ring' : 'border-border'"
        :data-theme-item="row.id"
        :data-theme-in-use="inUse(row) ? 'true' : undefined"
        :data-theme-kind="row.kind"
      >
        <button
          v-if="row.kind !== 'broken'"
          type="button"
          role="radio"
          class="relative block aspect-[8/5] w-full cursor-pointer overflow-hidden border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          :aria-checked="inUse(row)"
          :aria-label="row.label"
          data-theme-select
          @click="select(row)"
          @keydown.enter.prevent="select(row)"
        >
          <template v-if="row.colors !== null">
            <ThemeCardArt
              v-if="row.light !== null"
              :colors="row.light"
              half="left"
            />
            <ThemeCardArt
              :colors="row.colors"
              :half="row.light !== null ? 'right' : undefined"
            />
          </template>
        </button>
        <div
          v-else
          class="flex aspect-[8/5] w-full items-center justify-center border-b border-border bg-muted p-3 text-center text-xs text-muted-foreground"
          data-theme-broken
        >
          {{ row.problem }}
        </div>
        <div class="flex min-h-9 items-center gap-1 px-2.5 py-1">
          <div class="min-w-0 flex-1">
            <template v-if="renaming === row.id">
              <Input
                :ref="setRenameField"
                v-model="renameText"
                aria-label="Theme name"
                :aria-invalid="renameError !== null ? true : undefined"
                data-theme-rename-input
                @keydown.enter.prevent="commitRename(row)"
                @keydown.escape.stop="cancelRename"
                @blur="commitRename(row)"
              />
              <p
                v-if="renameError !== null"
                class="mt-1 text-sm text-destructive"
                role="alert"
                data-theme-rename-error
              >
                {{ renameError }}
              </p>
            </template>
            <span
              v-else
              class="block truncate text-chrome font-medium text-foreground"
              data-theme-name
              @click="row.kind !== 'broken' && select(row)"
            >
              {{ row.label }}
            </span>
          </div>
          <HoverHint
            v-if="row.kind === 'builtin' || row.kind === 'system'"
            text="Duplicate"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              :aria-label="`Duplicate ${row.label}`"
              data-theme-copy
              @click="duplicate(row)"
            >
              <Copy />
            </Button>
          </HoverHint>
          <DropdownMenu v-else>
            <DropdownMenuTrigger as-child>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                class="hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent"
                :aria-label="`More actions for ${row.label}`"
                data-theme-menu
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <!-- An item that opens a field takes the focus itself; the menu must not hand it back to its button. -->
            <DropdownMenuContent
              align="end"
              data-theme-menu-content
              @close-auto-focus="keepMenuAway"
            >
              <DropdownMenuItem
                v-if="row.kind === 'user'"
                data-theme-edit
                @select="editTheme(row.id)"
              >
                Edit colors
              </DropdownMenuItem>
              <DropdownMenuItem
                v-if="row.kind === 'user'"
                data-theme-duplicate
                @select="duplicateFromMenu(row)"
              >
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuItem
                v-if="row.kind === 'user'"
                data-theme-rename
                @select="renameFromMenu(row)"
              >
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                data-theme-delete
                @select="askDelete(row)"
              >
                Delete
              </DropdownMenuItem>
              <DropdownMenuItem
                v-if="row.kind === 'user'"
                data-theme-show-folder
                @select="showInFolder"
              >
                Show in folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>

    <form
      v-if="themeForm !== null"
      ref="formEl"
      class="mt-3 grid gap-3 rounded-lg border border-border bg-card p-3 text-card-foreground"
      data-theme-new-form
      :data-theme-form-kind="themeForm.kind"
      @submit.prevent="create"
      @keydown.escape="closeThemeForm"
    >
      <label class="flex items-center gap-3 text-sm">
        <span class="shrink-0">Name</span>
        <Input
          v-model="newName"
          placeholder="My theme"
          aria-label="New theme name"
          :aria-invalid="newError !== null ? true : undefined"
          data-theme-new-name
        />
      </label>
      <p
        v-if="themeForm.kind === 'copy'"
        class="text-sm text-muted-foreground"
        data-theme-copy-of
      >
        A copy of {{ copyOfRow?.label ?? 'the theme in use' }}, with every color as it is now.
      </p>
      <div
        v-else
        class="flex flex-wrap items-center gap-3 text-sm text-foreground"
      >
        <span>Start from</span>
        <ChoiceGroup
          v-model="newFrom"
          :options="FROM_CHOICES"
          label="Start from"
          item-attr="data-theme-new-from"
        />
      </div>
      <p
        v-if="newError !== null"
        class="text-sm text-destructive"
        role="alert"
        data-theme-new-error
      >
        {{ newError }}
      </p>
      <div class="flex gap-2">
        <Button
          type="submit"
          :disabled="busy"
          data-theme-new-create
        >
          {{ themeForm.kind === 'copy' ? 'Duplicate' : 'Create' }}
        </Button>
        <Button
          type="button"
          variant="ghost"
          data-theme-new-cancel
          @click="closeThemeForm"
        >
          Cancel
        </Button>
      </div>
    </form>

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent
        data-theme-delete-dialog
        class="sm:max-w-sm"
        @open-auto-focus="showStartingCancel"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {{ deleting?.label }}?</AlertDialogTitle>
          <AlertDialogDescription>
            The theme file goes to the Recycle Bin, so you can get it back from there.
            <template v-if="deleting !== null && inUse(deleting)">
              It is the theme in use, so Dark is used instead.
            </template>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter @keydown="moveButtonFocus">
          <AlertDialogCancel data-theme-delete-cancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            data-theme-delete-confirm
            @click="confirmDelete"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>
</template>
