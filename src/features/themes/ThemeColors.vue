<script setup lang="ts">
import { Copy, RotateCcw, X } from '@lucide/vue'
import { computed, reactive } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BUILT_IN_THEMES } from '@/lib/builtinThemes'
import { contrast, formatColor, toHexColor, toHexString, tryParseColor } from '@/lib/color'
import { settings } from '@/lib/settings'
import { checkThemeColor } from '@/lib/themeFile'
import { effectiveTokens } from '@/lib/themes'
import {
  CONTRAST_PAIRS,
  OPTIONAL_TOKENS,
  THEME_GROUPS,
  THEME_TOKENS,
  tokensOf,
  type ThemeGroup,
  type ThemeToken,
} from '@/lib/themeTokens'
import { usageOf } from '@/lib/themeTokenUsage'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import SubGroupHeading from '@/features/settings/SubGroupHeading.vue'
import { baseColorOf, changeDraftColor, changeThemeColor, flushThemeColors } from './customize'
import ColorPicker from './ColorPicker.vue'
import { currentTheme, themeDraft } from './store'

/**
 * The color editor in the theme Sheet: every token of the theme in force, in groups, each with a
 * swatch (it opens a color picker with an opacity slider and field), a text field, and a warning
 * when the color brings a required pair of text and surface under its contrast floor. A color
 * changed here is written to the theme's file as it changes. `filter` keeps the tokens whose label
 * or name holds it, in any case, and hides a group left empty. It edits the draft when one is open
 * (a color goes into the draft and onto the page, and nowhere else), otherwise the theme of the
 * user's in force, and draws nothing for a built-in theme. Loaded with the Settings screen
 * (settings-lazy).
 */
const { filter = '' } = defineProps<{ filter?: string }>()

const shown = computed(() => currentTheme.value)
const user = computed(() => shown.value.user)
const draft = computed(() => themeDraft.value)
const editing = computed(() => draft.value !== null || user.value !== null)
const colors = computed(() =>
  draft.value !== null ? draft.value.colors : effectiveTokens(shown.value),
)
/** The palette the colors being edited are based on. */
const basePalette = computed(() => draft.value?.palette ?? user.value?.base ?? null)
const baseName = computed(() =>
  basePalette.value === null ? '' : BUILT_IN_THEMES[basePalette.value].label,
)

/** A color changed: into the draft, or into the file of the theme in force. Null takes it out. */
function write(token: string, value: string | null, now = false): void {
  if (draft.value !== null) changeDraftColor(token, value)
  else void changeThemeColor(token, value, now)
}

const labels = new Map(THEME_TOKENS.map((token) => [token.name, token.label]))

/** Text typed into a field and not yet accepted, by token. The file's color shows when there is none. */
const drafts = reactive<Record<string, string>>({})
/** Why a typed color was refused, by token. The file keeps its color. */
const refused = reactive<Record<string, string>>({})

function valueOf(token: string): string {
  return colors.value.get(token) ?? ''
}

/** The color the theme itself holds for a token, in the draft or the file; undefined when it holds none. */
function ownOf(token: string): string | undefined {
  return draft.value !== null ? draft.value.colors.get(token) : user.value?.colors.get(token)
}

/**
 * Whether a token a theme may leave out is set, so it can be cleared. Clearing takes it out of the
 * theme, and what it colors keeps its own colors again (issue #22).
 */
function clearable(token: string): boolean {
  return OPTIONAL_TOKENS.has(token) && ownOf(token) !== undefined
}

function clear(token: string): void {
  delete drafts[token]
  delete refused[token]
  write(token, null, true)
}

/** Where the picker starts: the token's color, or for one not set, the text color. */
function pickerValue(token: string): string {
  const own = valueOf(token)
  return own !== '' || !OPTIONAL_TOKENS.has(token) ? own : valueOf('foreground')
}

/** The format every color is shown in. Only the display: a changed color is always written as hex (ISC-1275). */
const format = computed(() => settings.themes.colorFormat)

/** A color as the field shows it: in the chosen format, as stored when it already is in it. */
function displayed(token: string): string {
  return formatColor(valueOf(token), format.value)
}

function shownText(token: string): string {
  return drafts[token] ?? displayed(token)
}

/** What the popover sends: hex (the picker is asked for it), written as it changes. */
function onPick(token: string, text: string): void {
  delete drafts[token]
  delete refused[token]
  write(token, text)
}

function onType(token: string, text: string | number): void {
  drafts[token] = String(text)
}

/** Accepts what was typed when the field is left or Enter is pressed: checked, then written. */
function accept(token: string): void {
  const text = drafts[token]
  if (text === undefined) return
  // An empty field clears a color a theme may leave out.
  if (text.trim() === '' && OPTIONAL_TOKENS.has(token)) {
    if (clearable(token)) clear(token)
    else revert(token)
    return
  }
  const checked = checkThemeColor(text)
  if (!checked.ok) {
    refused[token] = checked.why
    return
  }
  delete drafts[token]
  delete refused[token]
  // Typed in any of the four formats, written as hex, and not at all when it is the color the file holds.
  if (!sameColor(checked.value, valueOf(token))) write(token, toHexColor(checked.value), true)
}

/** Whether two colors are the same one, whatever format each is written in. */
function sameColor(a: string, b: string): boolean {
  const first = tryParseColor(a)
  const second = tryParseColor(b)
  if (first === null || second === null) return a === b
  return toHexString(first) === toHexString(second)
}

/** The palette's color for a token, when the file holds a different one: what Reset goes back to. */
function resetTarget(token: string): string | null {
  const own = ownOf(token)
  const base = basePalette.value === null ? undefined : baseColorOf(basePalette.value, token)
  if (own === undefined || base === undefined || sameColor(own, base)) return null
  return base
}

function reset(token: string): void {
  const target = resetTarget(token)
  if (target === null) return
  delete drafts[token]
  delete refused[token]
  write(token, toHexColor(target), true)
}

/**
 * Puts a field's text on the clipboard as the field shows it: the chosen format, or what is typed.
 * An empty field copies nothing, so the clipboard keeps what it held.
 */
async function copy(token: string): Promise<void> {
  const text = shownText(token)
  if (text === '') return
  try {
    await (await getHost()).writeClipboard(text)
  } catch (error) {
    reportError(
      `Could not copy the color: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

function revert(token: string): void {
  delete drafts[token]
  delete refused[token]
}

/** The pairs of text and surface that are under their floor, as a line for each token in them. */
const warnings = computed(() => {
  const found = new Map<string, string[]>()
  if (settings.themes.hideContrastWarnings) return found
  for (const [text, surface, floor] of CONTRAST_PAIRS) {
    const a = tryParseColor(valueOf(text))
    const b = tryParseColor(valueOf(surface))
    if (a === null || b === null) continue
    const ratio = contrast(a, b)
    if (ratio >= floor) continue
    const line = `${labels.get(text) ?? text} on ${labels.get(surface) ?? surface}: contrast ${ratio.toFixed(2)}, it should be at least ${String(floor)}.`
    for (const token of [text, surface]) found.set(token, [...(found.get(token) ?? []), line])
  }
  return found
})

/** The tokens of a group that the filter keeps. */
function visibleTokens(group: ThemeGroup): readonly ThemeToken[] {
  // A name is shown as --name, so typing it with its dashes finds it too.
  const needle = filter.trim().toLowerCase().replace(/^--/, '')
  const all = tokensOf(group)
  if (needle === '') return all
  return all.filter(
    (token) =>
      token.label.toLowerCase().includes(needle) || token.name.toLowerCase().includes(needle),
  )
}

const groups = computed(() =>
  THEME_GROUPS.map((group) => ({ ...group, tokens: visibleTokens(group.id) })).filter(
    (group) => group.tokens.length > 0,
  ),
)
</script>

<template>
  <section
    v-if="editing"
    aria-label="Theme colors"
    data-theme-colors
  >
    <p
      v-if="groups.length === 0"
      class="mt-4 text-sm text-muted-foreground"
      data-theme-filter-empty
    >
      No color matches that.
    </p>
    <div
      v-for="group in groups"
      :key="group.id"
      class="mt-16 border-b border-border first:mt-2"
      :data-theme-group="group.id"
    >
      <SubGroupHeading :level="3">{{ group.label }}</SubGroupHeading>
      <p
        v-if="'description' in group && group.description !== undefined"
        class="mb-2 text-xs text-muted-foreground"
        data-theme-group-description
      >
        {{ group.description }}
      </p>
      <div
        v-for="token in group.tokens"
        :key="token.name"
        class="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 py-2"
        :data-theme-token="token.name"
      >
        <div class="col-span-full flex min-w-0 items-center gap-1">
          <HoverHint
            :text="usageOf(token.name)"
            side="top"
          >
            <span
              class="inline-block min-w-0 cursor-default text-sm text-foreground"
              data-theme-token-label
            >
              {{ token.label }}
            </span>
          </HoverHint>
          <HoverHint
            v-if="resetTarget(token.name) !== null"
            :text="`Reset to ${baseName}'s color`"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              class="-my-0.5"
              :aria-label="`Reset ${token.label}`"
              data-theme-reset
              @click="reset(token.name)"
            >
              <RotateCcw />
            </Button>
          </HoverHint>
          <HoverHint
            v-if="clearable(token.name)"
            text="Clear, so the text keeps its own colors"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              class="-my-0.5"
              :aria-label="`Clear ${token.label}`"
              data-theme-clear
              @click="clear(token.name)"
            >
              <X />
            </Button>
          </HoverHint>
          <!-- The token's name, flush with the right edge of the line the label is on. -->
          <HoverHint
            :text="usageOf(token.name)"
            side="top"
          >
            <code
              class="ml-auto inline-block shrink-0 cursor-default text-xs text-muted-foreground/80"
              data-theme-token-name
              >--{{ token.name }}</code
            >
          </HoverHint>
        </div>
        <ColorPicker
          v-if="tryParseColor(pickerValue(token.name)) !== null"
          :value="pickerValue(token.name)"
          :label="token.label"
          format="hex"
          :swatch="`var(--${token.name})`"
          @pick="(text: string) => onPick(token.name, text)"
          @close="flushThemeColors()"
        />
        <span
          v-else
          class="relative size-7 shrink-0 rounded-md border border-border"
          :style="{ backgroundColor: `var(--${token.name})` }"
          aria-hidden="true"
          data-theme-swatch
        />
        <!-- The copy button sits inside the field's right end; the field keeps room for it. -->
        <div class="relative min-w-0">
          <Input
            :model-value="shownText(token.name)"
            :aria-label="token.label"
            :aria-invalid="refused[token.name] !== undefined ? true : undefined"
            :placeholder="OPTIONAL_TOKENS.has(token.name) ? 'Not set' : undefined"
            class="pr-8 font-mono text-xs"
            data-theme-text
            @update:model-value="(text: string | number) => onType(token.name, text)"
            @change="accept(token.name)"
            @keydown.enter="accept(token.name)"
            @keydown.esc="revert(token.name)"
          />
          <HoverHint text="Copy">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              class="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground"
              :aria-label="`Copy ${token.label}`"
              :disabled="shownText(token.name) === ''"
              data-theme-copy-color
              @click="copy(token.name)"
            >
              <Copy />
            </Button>
          </HoverHint>
        </div>
        <p
          v-if="refused[token.name] !== undefined"
          role="alert"
          class="col-span-full text-xs text-destructive"
          data-theme-error
        >
          {{ refused[token.name] }}
        </p>
        <p
          v-for="line in warnings.get(token.name) ?? []"
          :key="line"
          role="status"
          class="col-span-full text-xs text-warning"
          data-theme-warning
        >
          {{ line }}
        </p>
      </div>
    </div>
  </section>
</template>
