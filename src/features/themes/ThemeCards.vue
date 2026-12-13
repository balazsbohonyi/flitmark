<script setup lang="ts">
import { moveButtonFocus, showStartingCancel } from '@/components/questionKeys'
import { Copy, EllipsisVertical, FolderOpen, Lock, Palette, Pencil, Trash2 } from '@lucide/vue'
import { computed, nextTick, reactive, ref } from 'vue'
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { requestSettingChange } from '@/features/settings/store'
import SubGroupHeading from '@/features/settings/SubGroupHeading.vue'
import ThemeCardArt from './ThemeCardArt.vue'
import { BUILT_IN_THEMES, type BuiltInId } from '@/lib/builtinThemes'
import { settings } from '@/lib/settings'
import { effectiveTokens, slotKey, SYSTEM_THEME } from '@/lib/themes'
import { deleteTheme, editTheme, openThemesFolder, renameTheme, startThemeDraft } from './customize'
import { themeDraft, themeSlots } from './store'

/**
 * Every theme there is, as a grid of cards: System first, then the built-in ones (Dark, Light, Onyx,
 * Monochrome, Sepia, Fjord, Moss), then the user's own by name. A card draws a small app in the theme's colors
 * (`ThemeCardArt`) over a footer with its name and five swatches of its palette. A click
 * or Enter on the picture uses the theme. A built-in or System card has a copy icon to Duplicate it;
 * a card of the user's has a menu: Edit colors, Duplicate, Rename, Delete and Show in folder. New theme
 * and Duplicate open the theme Sheet as a draft, so a click on a card does nothing while one is
 * open. Loaded with the Settings screen (settings-lazy).
 *
 * New theme is in the heading row, at the right as the Density toggle is in its row; with `heading` off
 * (a search shows the cards under its own results) the row holds the button alone. The grid takes its
 * number of columns from the width of the section (P9.3-T16): see `GRID_COLUMNS` in the template's
 * classes and the test that holds them to the rules in `tests/features/themeCards.test.ts`.
 */

withDefaults(
  defineProps<{
    /** Why the theme setting is not in force as written (a missing or refused theme), if it is not. */
    problem: string | null
    /** Draws the Themes heading at the left of the row that holds New theme. */
    heading?: boolean
  }>(),
  { heading: false },
)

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

/** The built-in themes in the order the cards show them, after System. */
const CARD_ORDER = [
  'dark',
  'light',
  'onyx',
  'monochrome',
  'sepia',
  'fjord',
  'moss',
] as const satisfies readonly BuiltInId[]

/** The colors a footer swatch shows, in order; System shows the first three of Light and then of Dark. */
const SWATCH_TOKENS = ['background', 'card', 'foreground', 'primary', 'accent'] as const
const SYSTEM_SWATCH_TOKENS = ['background', 'foreground', 'primary'] as const

/** The swatches of a row: its own five, or three of Light and three of Dark for System. */
function swatchesOf(row: Row): { readonly token: string; readonly color: string }[] {
  const pick = (
    colors: ReadonlyMap<string, string> | null,
    tokens: readonly string[],
  ): { token: string; color: string }[] =>
    colors === null
      ? []
      : tokens.flatMap((token) => {
          const color = colors.get(token)
          return color === undefined ? [] : [{ token, color }]
        })
  return row.kind === 'system'
    ? [...pick(row.light, SYSTEM_SWATCH_TOKENS), ...pick(row.colors, SYSTEM_SWATCH_TOKENS)]
    : pick(row.colors, SWATCH_TOKENS)
}

const tokensOf = (palette: keyof typeof BUILT_IN_THEMES): Map<string, string> =>
  effectiveTokens({ palette, overrides: new Map() })

const rows = computed<readonly Row[]>(() => {
  const list: Row[] = [
    {
      id: SYSTEM_THEME,
      label: 'System',
      kind: 'system',
      problem: null,
      // System follows the operating system: Light on the left of the card and Dark on the right.
      colors: tokensOf('dark'),
      light: tokensOf('light'),
    },
    ...CARD_ORDER.map((id) => ({
      id,
      label: BUILT_IN_THEMES[id].label,
      kind: 'builtin' as const,
      problem: null,
      colors: tokensOf(id),
      light: null,
    })),
  ]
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
  void startThemeDraft({ kind: 'copy', of: row.id })
}

/** The copy icon of a built-in card has no menu to hand the focus back from. */
function duplicate(row: Row): void {
  void startThemeDraft({ kind: 'copy', of: row.id })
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

/** True while a rename is being saved, so a second press does nothing. */
const busy = ref(false)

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

/** A theme being made in the Sheet owns the page: until it is created or cancelled, no card acts. */
const drafting = computed(() => themeDraft.value !== null)

const select = (row: Row): void => {
  if (drafting.value) return
  void requestSettingChange('theme', row.id)
}
</script>

<template>
  <div data-theme-area>
    <div
      class="flex items-center gap-3"
      :class="heading ? 'mt-10 mb-1 justify-between' : 'mt-2 justify-end'"
      data-theme-header
    >
      <SubGroupHeading
        v-if="heading"
        flush
        data-settings-themes-heading
      >
        Themes
      </SubGroupHeading>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="shrink-0"
        :disabled="drafting"
        data-theme-new
        @click="startThemeDraft({ kind: 'new' })"
      >
        New theme
      </Button>
    </div>
    <section
      aria-label="Themes"
      class="@container"
      :class="drafting ? 'opacity-60' : undefined"
      :inert="drafting || undefined"
      :data-theme-drafting="drafting ? 'true' : undefined"
      data-theme-list
    >
      <p class="mt-2 text-chrome text-muted-foreground">
        Select a theme to use it, or make your own: a new theme starts from a palette you pick, and
        its colors are yours to change in the Sheet.
      </p>

      <p
        v-if="problem !== null"
        class="mt-2 text-sm text-destructive"
        role="alert"
        data-theme-problem
      >
        {{ problem }}
      </p>

      <div
        class="mt-3 grid grid-cols-[minmax(0,20rem)] justify-start gap-12 p-2 @[36rem]:grid-cols-[repeat(2,minmax(0,20rem))] @[52rem]:grid-cols-[repeat(3,minmax(0,20rem))] @[74rem]:grid-cols-[repeat(4,minmax(0,20rem))]"
        role="radiogroup"
        aria-label="Themes"
        data-theme-grid
      >
        <div
          v-for="row in rows"
          :key="row.id"
          class="@container relative flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
          :class="inUse(row) ? 'outline-3 outline-offset-4 outline-ring' : undefined"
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
          <!-- Name and lock to the left, the action to the right, the swatches between them (ISC-1308 to ISC-1310),
               by the width of the card. From 19rem two equal outer columns put the swatches at the middle of the card.
               From 14rem, the width at which the longest built-in name, the swatches and the action fit, the swatches
               are centered in the room the name leaves, and the name is what gives way: a built-in name is whole at
               every width and a longer one is cut with an ellipsis, its full text on hover. Narrower than that the
               swatches are hidden. -->
          <div
            class="grid min-h-9 grid-cols-[minmax(0,1fr)_auto] items-center gap-1 px-2 py-1"
            :class="
              renaming !== row.id && row.kind !== 'broken'
                ? '@[14rem]:grid-cols-[minmax(0,max-content)_minmax(min-content,1fr)_auto] @[19rem]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]'
                : undefined
            "
            data-theme-footer
          >
            <div class="min-w-0">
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
              <div
                v-else
                class="flex min-w-0 items-center gap-1.5"
              >
                <HoverHint
                  :text="row.label"
                  when-truncated
                  side="bottom"
                >
                  <span
                    class="min-w-0 truncate text-chrome font-medium text-foreground"
                    data-theme-name
                    @click="row.kind !== 'broken' && select(row)"
                  >
                    {{ row.label }}
                  </span>
                </HoverHint>
                <HoverHint
                  v-if="row.kind === 'builtin' || row.kind === 'system'"
                  text="Built-in"
                >
                  <span
                    class="inline-flex shrink-0 text-muted-foreground"
                    role="img"
                    aria-label="Built-in"
                    data-theme-builtin
                  >
                    <Lock class="size-3" />
                  </span>
                </HoverHint>
              </div>
            </div>
            <span
              v-if="renaming !== row.id && row.kind !== 'broken'"
              class="col-start-2 hidden items-center gap-[3px] justify-self-center @[14rem]:flex"
              aria-hidden="true"
              data-theme-swatches
            >
              <span
                v-for="(swatch, at) in swatchesOf(row)"
                :key="at"
                class="size-3 rounded-[3px] border border-border"
                :style="{ backgroundColor: swatch.color }"
                :data-theme-swatch="swatch.token"
              />
            </span>
            <HoverHint
              v-if="row.kind === 'builtin' || row.kind === 'system'"
              text="Duplicate"
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                class="-col-start-2 justify-self-end"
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
                  class="-col-start-2 justify-self-end hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent"
                  :aria-label="`More actions for ${row.label}`"
                  data-theme-menu
                >
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <!-- An item that opens a field takes the focus itself; the menu must not hand it back to its button. -->
              <DropdownMenuContent
                align="end"
                class="min-w-40"
                data-theme-menu-content
                @close-auto-focus="keepMenuAway"
              >
                <DropdownMenuItem
                  v-if="row.kind === 'user'"
                  data-theme-edit
                  @select="editTheme(row.id)"
                >
                  <Palette />
                  Edit colors
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="row.kind === 'user'"
                  data-theme-duplicate
                  @select="duplicateFromMenu(row)"
                >
                  <Copy />
                  Duplicate
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="row.kind === 'user'"
                  data-theme-rename
                  @select="renameFromMenu(row)"
                >
                  <Pencil />
                  Rename
                </DropdownMenuItem>
                <DropdownMenuItem
                  v-if="row.kind === 'user'"
                  data-theme-show-folder
                  @select="showInFolder"
                >
                  <FolderOpen />
                  Show in folder
                </DropdownMenuItem>
                <DropdownMenuSeparator v-if="row.kind === 'user'" />
                <DropdownMenuItem
                  variant="destructive"
                  data-theme-delete
                  @select="askDelete(row)"
                >
                  <Trash2 />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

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
  </div>
</template>
