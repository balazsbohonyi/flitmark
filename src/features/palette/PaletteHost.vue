<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue'
import { describe, followerOfTab, openInActivePane } from '@/documents/store'
import { indexStatus } from '@/features/index/status'
import { dirtyMarkdownBuffers } from '@/features/links/rewrite'
import { activeDocumentHeadings, type ResolvedHeading } from '@/features/outline/copyLink'
import { parseLineTarget } from '@/editor/goToLine'
import { headingAnchors } from '@/editor/headingSlug'
import { getHost } from '@/platform'
import type { QuickOpenAnswer } from '@/platform/quickOpen'
import type { WorkspaceHeadingItem, WorkspaceHeadingsAnswer } from '@/platform/outline'
import { commandForEvent, runCommand } from '@/workbench/commands'
import { refreshDevtools } from '@/workbench/devtools'
import { focusActiveEditor } from '@/workbench/focus'
import { detectPlatform } from '@/workbench/keybinding'
import { changeSettingFromCommand } from '@/features/settings/quick'
import FileIcon from '@/features/tree/FileIcon.vue'
import FolderIcon from '@/features/tree/FolderIcon.vue'
import { isHiddenByName, showFolderInSidebar } from '@/features/tree/store'
import { startHeadingJump, type HeadingJump } from './headingJump'
import { startLineJump, type LineJump } from './lineJump'
import {
  commandRows,
  fileHeadingRows,
  fileRow,
  folderRow,
  segments,
  themeRows,
  workspaceHeadingRow,
  type PickRow,
} from './rows'
import { closePalette, paletteMode, PICKER_KEY_IDS, type PaletteMode } from './state'
import { reportError } from '@/shell/toasts'

// One box for all the pickers: the file picker (Ctrl+P, with @, #, >, : prefixes), the command
// palette (Ctrl+Shift+P), the theme list, Go to line (Ctrl+G), and heading jumpers.
const { mode } = defineProps<{ mode: PaletteMode }>()

const LIMIT = 50
const PAGE = 8
/** How often the list is asked for again while headings are being read. */
const REFRESH_MS = 250

const input = useTemplateRef<HTMLInputElement>('input')
const list = useTemplateRef<HTMLElement>('list')
const query = ref('')
const selected = ref(0)
const answer = ref<QuickOpenAnswer | null>(null)
const workspaceHeadings = shallowRef<WorkspaceHeadingsAnswer | null>(null)
const failure = ref<string | null>(null)
const platform = detectPlatform()

/** Effective mode after inspecting leading prefixes (`@`, `#`, `>`, `:`) when opened in `files` mode. */
const effectiveMode = computed<PaletteMode>(() => {
  if (mode !== 'files') return mode
  const raw = query.value
  if (raw.startsWith('@')) return 'fileHeadings'
  if (raw.startsWith('#')) return 'workspaceHeadings'
  if (raw.startsWith('>')) return 'commands'
  if (raw.startsWith(':')) return 'line'
  return 'files'
})

/** Query text with any mode-switching prefix stripped. */
const subQuery = computed(() => {
  if (mode === 'files' && effectiveMode.value !== 'files') return query.value.slice(1)
  return query.value
})

const fileHeadings = ref<readonly ResolvedHeading[]>([])
let lineJump: LineJump | null = null
let headingJump: HeadingJump | null = null
let accepted = false

function ensureLineJump(): LineJump | null {
  lineJump ??= startLineJump()
  return lineJump
}

function clearLineJump(): void {
  if (lineJump !== null && !accepted) lineJump.cancel()
  lineJump = null
}

function ensureHeadingJump(): HeadingJump | null {
  headingJump ??= startHeadingJump()
  return headingJump
}

function clearHeadingJump(): void {
  if (headingJump !== null && !accepted) headingJump.cancel()
  headingJump = null
}

if (mode === 'commands') void refreshDevtools()
if (mode === 'line') ensureLineJump()
if (mode === 'fileHeadings') {
  fileHeadings.value = activeDocumentHeadings()
  ensureHeadingJump()
}

/** The folders the sidebar can show, then the files. A folder the tree hides cannot be shown. */
function fileRows(found: QuickOpenAnswer): PickRow[] {
  const folders = found.folders.filter((folder) => !isHiddenByName(folder.path))
  return [...folders.map(folderRow), ...found.items.map(fileRow)]
}

const rows = computed<PickRow[]>(() => {
  switch (effectiveMode.value) {
    case 'files':
      return answer.value === null ? [] : fileRows(answer.value)
    case 'themes':
      return themeRows(subQuery.value)
    case 'commands':
      return commandRows(subQuery.value)
    case 'fileHeadings':
      return fileHeadingRows(fileHeadings.value, subQuery.value)
    case 'workspaceHeadings':
      return workspaceHeadings.value === null
        ? []
        : workspaceHeadings.value.items.map(workspaceHeadingRow)
    case 'line':
      return []
    default: {
      const unreachable: never = effectiveMode.value
      return unreachable
    }
  }
})

const searching = computed(
  () =>
    (effectiveMode.value === 'files' && answer.value === null && failure.value === null) ||
    (effectiveMode.value === 'workspaceHeadings' &&
      workspaceHeadings.value === null &&
      failure.value === null),
)

const TEXTS: Record<PaletteMode, { title: string; placeholder: string }> = {
  files: {
    title: 'Go to file',
    placeholder: 'Type a file name, or @ headings, # workspace headings, > commands, : line',
  },
  commands: { title: 'Command palette', placeholder: 'Type the name of a command' },
  themes: { title: 'Switch theme', placeholder: 'Pick a theme' },
  line: { title: 'Go to line', placeholder: 'Line, or line:column' },
  fileHeadings: { title: 'Go to heading in file', placeholder: 'Type part of a heading' },
  workspaceHeadings: {
    title: 'Go to heading in workspace',
    placeholder: 'Search headings across open folders',
  },
}
const title = computed(() => TEXTS[effectiveMode.value].title)
const placeholder = computed(() => TEXTS[mode].placeholder)
const hasList = computed(() => effectiveMode.value !== 'line')
const optionId = (index: number): string => `palette-option-${index}`

/** What the Go to line box says under what is typed. */
function lineSummary(): string {
  const jump = ensureLineJump()
  const range = `Lines 1 to ${String(jump?.lines ?? 1)}`
  const typed = subQuery.value.trim()
  return typed === '' || parseLineTarget(typed) !== null ? range : `Not a line number. ${range}`
}

const spelled = (count: number): string => count.toLocaleString('en')

/** How far the headings of the workspace were read. */
function readingNote(found: WorkspaceHeadingsAnswer): string {
  if (found.files === 0) return 'Reading headings...'
  return `Reading headings, ${spelled(found.filesRead)} of ${spelled(found.files)} files`
}

const summary = computed(() => {
  const active = effectiveMode.value
  if (active === 'line') return lineSummary()
  if (failure.value !== null) return failure.value
  if (searching.value)
    return active === 'workspaceHeadings' ? 'Reading headings...' : 'Reading the folders...'
  if (rows.value.length === 0) {
    if (active === 'commands') return 'No command matches'
    if (active === 'themes') return 'No theme matches'
    if (active === 'fileHeadings') {
      return fileHeadings.value.length === 0
        ? 'This document has no headings'
        : 'No heading matches'
    }
    if (active === 'workspaceHeadings') {
      const found = workspaceHeadings.value
      return found?.reading === true ? readingNote(found) : 'No workspace heading matches'
    }
    if (answer.value !== null && answer.value.indexed === 0) return 'The open folders have no files'
    return 'No file or folder matches'
  }
  return ''
})

const footer = computed(() => {
  if (effectiveMode.value === 'files' && answer.value !== null) {
    const shown = answer.value.items.length
    const parts: string[] = []
    if (answer.value.total > shown) parts.push(`${shown} of ${answer.value.total} files`)
    if (answer.value.truncated)
      parts.push('only the first files of a very large folder are searched')
    return parts.join(', ')
  }
  if (effectiveMode.value === 'workspaceHeadings' && workspaceHeadings.value !== null) {
    const shown = workspaceHeadings.value.items.length
    const parts: string[] = []
    if (workspaceHeadings.value.total > shown)
      parts.push(`${shown} of ${spelled(workspaceHeadings.value.total)} headings`)
    if (workspaceHeadings.value.truncated)
      parts.push('Some headings are left out, there are too many')
    // With no rows the line above the footer says it.
    if (workspaceHeadings.value.reading && shown > 0)
      parts.push(readingNote(workspaceHeadings.value))
    return parts.join('. ')
  }
  return ''
})

let sequence = 0

/** Asks the index for the matching folders and the best files. */
async function searchFiles(keep?: string): Promise<void> {
  const mine = ++sequence
  try {
    const host = await getHost()
    const result = await host.quickOpenQuery(subQuery.value, LIMIT)
    if (mine !== sequence) return
    answer.value = result
    failure.value = null
    const at = keep === undefined ? -1 : rows.value.findIndex((row) => row.key === keep)
    selected.value = at >= 0 ? at : 0
  } catch (error) {
    if (mine === sequence) failure.value = `Could not search the files: ${describe(error)}`
  }
}

/** Names this opening of the picker for Rust, which holds the unsaved text it was sent under it. */
const session = Date.now()
let begun: Promise<void> | null = null
let refresh: ReturnType<typeof setTimeout> | undefined

/** Sends the unsaved text, once. No document can change while the picker is open. */
async function beginHeadings(): Promise<void> {
  const host = await getHost()
  await host.workspaceHeadingsBegin(session, dirtyMarkdownBuffers())
}

const isSame = (a: WorkspaceHeadingItem, b: WorkspaceHeadingItem): boolean =>
  workspaceHeadingRow(a).key === workspaceHeadingRow(b).key

/**
 * The answer with `item` still in it. Better matches can push the selected row past the end of the
 * list, and Enter must not open another one then: the row stays where it is. When the list holds
 * every match and not this one, its heading is gone.
 */
function withItem(
  found: WorkspaceHeadingsAnswer,
  item: WorkspaceHeadingItem,
  at: number,
): WorkspaceHeadingsAnswer {
  const { items, total } = found
  if (total <= items.length || items.some((other) => isSame(other, item))) return found
  return { ...found, items: [...items.slice(0, at), item, ...items.slice(at, -1)] }
}

/**
 * Asks Rust for headings matching `subQuery` across open workspace folders, and again while there
 * are more to be read. A refresh keeps the row that is selected when its answer comes.
 */
async function searchWorkspaceHeadings(isRefresh = false): Promise<void> {
  const mine = ++sequence
  clearTimeout(refresh)
  try {
    begun ??= beginHeadings()
    await begun
    const host = await getHost()
    if (mine !== sequence) return
    const result = await host.workspaceHeadingsQuery(subQuery.value, LIMIT)
    if (mine !== sequence) return
    const at = selected.value
    const kept = isRefresh ? workspaceHeadings.value?.items[at] : undefined
    workspaceHeadings.value = kept === undefined ? result : withItem(result, kept, at)
    failure.value = null
    selected.value = Math.max(
      0,
      kept === undefined
        ? 0
        : workspaceHeadings.value.items.findIndex((item) => isSame(item, kept)),
    )
    if (result.reading) refresh = setTimeout(() => void searchWorkspaceHeadings(true), REFRESH_MS)
  } catch (error) {
    if (mine !== sequence) return
    begun = null
    failure.value = `Could not search headings: ${describe(error)}`
  }
}

onUnmounted(() => {
  // An answer still on its way is for nobody.
  sequence++
  clearTimeout(refresh)
  void begun
    ?.then(getHost)
    .then((host) => host.workspaceHeadingsEnd(session))
    .catch((error: unknown) => {
      console.error('The heading search did not end', error)
    })
})

onMounted(() => {
  input.value?.focus()
  if (effectiveMode.value === 'files') void searchFiles()
  else if (effectiveMode.value === 'workspaceHeadings') void searchWorkspaceHeadings()
  else if (effectiveMode.value === 'fileHeadings') previewSelectedHeading()
  if (mode === 'themes')
    selected.value = Math.max(
      0,
      rows.value.findIndex((row) => row.detail !== ''),
    )
})

watch(indexStatus, (now, before) => {
  if (effectiveMode.value === 'files' && (now.indexing || before.indexing)) {
    void searchFiles(rows.value[selected.value]?.key)
  }
  // The folders were read again, which may have found files with other headings.
  if (effectiveMode.value === 'workspaceHeadings' && before.indexing && !now.indexing) {
    void searchWorkspaceHeadings(true)
  }
})

function previewSelectedHeading(): void {
  if (effectiveMode.value !== 'fileHeadings') return
  const row = rows.value[selected.value]
  if (row?.line !== undefined) ensureHeadingJump()?.preview(row.line)
}

/** What a change of mode sets up and takes down. The search for the new mode comes after it. */
function changeMode(next: PaletteMode, prev: PaletteMode): void {
  failure.value = null
  // Whatever the mode before asked for is no longer wanted.
  sequence++
  clearTimeout(refresh)
  if (prev === 'line' && next !== 'line') clearLineJump()
  if (prev === 'fileHeadings' && next !== 'fileHeadings') clearHeadingJump()
  if (next === 'commands') void refreshDevtools()
  if (next === 'fileHeadings') {
    fileHeadings.value = activeDocumentHeadings()
    ensureHeadingJump()
  } else if (next === 'workspaceHeadings') {
    workspaceHeadings.value = null
  }
}

// One watcher for both, so a prefix that changes the mode asks once and not twice.
watch([effectiveMode, query], ([active], [prev]) => {
  selected.value = 0
  if (active !== prev) changeMode(active, prev)
  if (active === 'files') void searchFiles()
  else if (active === 'workspaceHeadings') void searchWorkspaceHeadings()
  else if (active === 'line') ensureLineJump()?.show(subQuery.value)
  else if (active === 'fileHeadings') previewSelectedHeading()
})

// Left any other way than by Enter, Go to line and Go to heading restore prior caret & scroll.
onUnmounted(() => {
  if (accepted) return
  if (lineJump !== null) {
    lineJump.cancel()
    if (paletteMode.value === null) focusActiveEditor()
  }
  if (headingJump !== null) {
    headingJump.cancel()
    if (paletteMode.value === null) focusActiveEditor()
  }
})

function acceptLine(): void {
  if (ensureLineJump()?.show(subQuery.value) !== true) return
  accepted = true
  closePalette()
  focusActiveEditor()
}

watch(rows, (now) => {
  if (selected.value >= now.length) selected.value = Math.max(0, now.length - 1)
})

watch(selected, async () => {
  previewSelectedHeading()
  await nextTick()
  list.value?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
})

async function accept(at: number): Promise<void> {
  const active = effectiveMode.value
  if (active === 'line') {
    acceptLine()
    return
  }
  const row = rows.value[at]
  if (row === undefined || row.disabled) return
  if (active === 'fileHeadings') {
    if (row.line !== undefined) ensureHeadingJump()?.commit(row.line)
    accepted = true
    closePalette()
    focusActiveEditor()
    return
  }
  closePalette()
  try {
    if (row.icon === 'folder') await showFolderInSidebar(row.key)
    else if (active === 'files') {
      await openInActivePane(row.key)
      focusActiveEditor()
    } else if (active === 'workspaceHeadings' && row.path !== undefined) {
      const tab = await openInActivePane(row.path)
      const follower = followerOfTab(tab)
      if (follower !== undefined) {
        // The file may have changed since its headings were read: its anchor finds the heading then.
        const doc = follower.state.doc
        const anchor = headingAnchors(doc).find((heading) => heading.slug === row.slug)
        const line = Math.min(Math.max(row.line ?? 1, 1), doc.lines)
        follower.reveal(anchor?.from ?? doc.line(line).from)
      }
      focusActiveEditor()
    } else if (active === 'themes') await changeSettingFromCommand('theme', row.key)
    else await runCommand(row.key)
  } catch (error) {
    if (active === 'files' || active === 'workspaceHeadings') {
      const verb = row.icon === 'folder' ? 'show' : 'open'
      reportError(`Could not ${verb} ${row.path ?? row.key}: ${describe(error)}`)
    } else console.error(`Command "${row.key}" failed`, error)
  }
}

function move(by: number): void {
  const count = rows.value.length
  if (count === 0) return
  selected.value = (selected.value + by + count) % count
}

function page(by: number): void {
  const count = rows.value.length
  if (count === 0) return
  selected.value = Math.min(count - 1, Math.max(0, selected.value + by))
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return
  const command = commandForEvent(event, platform)
  if (command !== undefined && !PICKER_KEY_IDS.has(command.id)) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      move(1)
      break
    case 'ArrowUp':
      event.preventDefault()
      move(-1)
      break
    case 'PageDown':
      event.preventDefault()
      page(PAGE)
      break
    case 'PageUp':
      event.preventDefault()
      page(-PAGE)
      break
    case 'Enter':
      event.preventDefault()
      void accept(selected.value)
      break
    case 'Escape':
      event.preventDefault()
      closePalette()
      break
    case 'Tab':
      event.preventDefault()
      break
  }
}
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex justify-center bg-background/40 px-3 pt-[12vh]"
    data-palette
    :data-mode="effectiveMode"
    @mousedown.self="closePalette"
  >
    <div
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      class="flex max-h-[60vh] w-[min(36rem,100%)] flex-col self-start overflow-hidden rounded-md border border-border bg-popover text-chrome text-popover-foreground shadow-lg"
    >
      <input
        ref="input"
        v-model="query"
        type="text"
        :role="hasList ? 'combobox' : undefined"
        :aria-label="hasList ? undefined : title"
        :aria-autocomplete="hasList ? 'list' : undefined"
        :aria-expanded="hasList ? 'true' : undefined"
        :aria-controls="hasList ? 'palette-list' : undefined"
        :aria-activedescendant="rows.length > 0 ? optionId(selected) : undefined"
        :placeholder="placeholder"
        spellcheck="false"
        autocomplete="off"
        data-palette-input
        class="w-full border-b border-border bg-transparent px-3 py-2 outline-none placeholder:text-muted-foreground"
        @keydown="onKeydown"
      />
      <ul
        v-if="hasList"
        id="palette-list"
        ref="list"
        role="listbox"
        :aria-label="title"
        class="min-h-0 flex-1 overflow-y-auto overscroll-none py-1"
      >
        <li
          v-for="(row, index) in rows"
          :id="optionId(index)"
          :key="row.key"
          role="option"
          :aria-selected="index === selected"
          :aria-disabled="row.disabled"
          data-palette-row
          class="flex items-baseline gap-3 px-3 py-1 [contain-intrinsic-size:auto_1.75rem] [content-visibility:auto]"
          :class="[
            index === selected ? 'bg-accent text-accent-foreground' : '',
            row.disabled ? 'text-muted-foreground' : '',
          ]"
          @mousemove="selected = index"
          @click="accept(index)"
        >
          <span class="shrink-0">
            <span
              v-if="row.badge"
              class="mr-1.5 inline-block text-xs text-muted-foreground tabular-nums"
              >{{ row.badge }}</span
            >
            <FolderIcon
              v-if="row.icon === 'folder'"
              class="mr-1.5 inline-block align-[-0.2em] text-muted-foreground"
            />
            <FileIcon
              v-else-if="row.icon === 'file'"
              :name="row.label"
              class="mr-1.5 inline-block align-[-0.2em]"
            />
            <template
              v-for="(part, at) in segments(row.label, row.labelHits)"
              :key="at"
            >
              <b
                v-if="part.hit"
                class="font-semibold text-primary"
                >{{ part.text }}</b
              >
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
          <span
            class="min-w-0 flex-1 truncate text-muted-foreground"
            :class="effectiveMode !== 'files' ? 'text-right' : ''"
          >
            <template
              v-for="(part, at) in segments(row.detail, row.detailHits)"
              :key="at"
            >
              <b
                v-if="part.hit"
                class="font-semibold text-primary"
                >{{ part.text }}</b
              >
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
          <span
            v-if="row.state !== null"
            data-palette-state
            class="shrink-0 text-xs"
            :class="row.state ? 'font-medium text-foreground' : 'text-muted-foreground'"
            >{{ row.state ? 'On' : 'Off' }}</span
          >
        </li>
      </ul>
      <p
        v-if="summary !== ''"
        role="status"
        data-palette-summary
        class="px-3 py-2 text-muted-foreground"
      >
        {{ summary }}
      </p>
      <p
        v-if="footer !== ''"
        data-palette-footer
        class="border-t border-border px-3 py-1 text-muted-foreground"
      >
        {{ footer }}
      </p>
    </div>
  </div>
</template>
