<script setup lang="ts">
import { GitBranch } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatReadingTime, type DocumentStats } from '@/editor/textStats'
import { indexCutNote, indexStatus } from '@/features/index/status'
import { zoomNote } from '@/features/settings/zoom'
import { activeDocumentStats, fileStatus, watchFileStatus } from '@/features/status/fileStatus'
import { gitBranch, watchGitBranch } from '@/features/status/gitBranch'
import { runCommand } from '@/workbench/commands'
import { COMMAND_IDS } from '@/workbench/defaultCommands'
import { findCount } from '@/workbench/find'
import { focusActiveEditor } from '@/workbench/focus'

// The zoom level for a moment after it changes; else the match count of the find bar for the
// focused pane, when one is open; else the note about a folder too big to index whole. Things that
// went wrong are toasts (shell/toasts.ts).
const text = computed(
  () =>
    (zoomNote.value || undefined) ?? (findCount.value || undefined) ?? (indexCutNote.value || ''),
)

onBeforeUnmount(watchFileStatus())
onBeforeUnmount(watchGitBranch())

const counted = (count: number, one: string): string =>
  `${count.toLocaleString('en-US')} ${one}${count === 1 ? '' : 's'}`

const position = computed(() => {
  const file = fileStatus.value
  if (file === null) return ''
  const at = `Ln ${String(file.line)}, Col ${String(file.column)}`
  const picked = file.selection
  if (picked === null) return at
  return `${at} (${counted(picked.chars, 'char')}, ${counted(picked.lines, 'line')})`
})

const wordsText = computed(() => {
  const words = fileStatus.value?.words
  return words === null || words === undefined ? '' : counted(words, 'word')
})

/** The static items after the word count, in order; those with nothing to say are left out. */
const facts = computed(() => {
  const file = fileStatus.value
  if (file === null) return []
  return [
    { name: 'eol', text: file.eol },
    { name: 'encoding', text: file.encoding },
    { name: 'language', text: file.language },
  ].filter((fact) => fact.text !== '')
})

const statsOpen = ref(false)
const stats = shallowRef<DocumentStats | null>(null)

watch(statsOpen, (open) => {
  stats.value = open ? activeDocumentStats() : null
})

watch(
  () => fileStatus.value?.words ?? null,
  (words) => {
    if (words === null && statsOpen.value) statsOpen.value = false
  },
)

function restoreEditorFocus(event: Event): void {
  event.preventDefault()
  focusActiveEditor()
}

const number = (value: number): string => value.toLocaleString('en-US')
</script>

<template>
  <footer
    class="flex h-statusbar shrink-0 items-center gap-4 overflow-hidden border-t border-handle bg-statusbar px-3 text-xs text-statusbar-foreground select-none"
  >
    <!-- Of the repository that holds the focused file. In a narrow window a long name is cut
         before the position is. -->
    <span
      v-if="gitBranch !== null"
      class="flex max-w-2/5 min-w-0 shrink-1000 items-center gap-1 whitespace-nowrap"
      data-status-branch
    >
      <GitBranch
        class="size-3 shrink-0"
        aria-hidden="true"
      />
      <span class="sr-only">Git branch</span>
      <span
        class="truncate"
        data-branch-name
        >{{ gitBranch }}</span
      >
    </span>
    <!-- Takes the room the rest leaves, so in a narrow window the message is what is cut. -->
    <span
      class="min-w-0 flex-1 truncate"
      aria-live="polite"
      data-status-text
    >
      {{ text }}
    </span>
    <!-- Only while a folder is being read: the label and a thin bar of how far along. -->
    <span
      v-if="indexStatus.indexing"
      class="flex shrink-0 items-center gap-2"
      data-index-status
    >
      <span>Indexing</span>
      <span
        class="block h-1 w-24 overflow-hidden rounded-full bg-statusbar-foreground/20"
        role="progressbar"
        aria-label="Indexing"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="indexStatus.percent"
      >
        <span
          class="block h-full bg-primary"
          :style="{ width: `${indexStatus.percent}%` }"
          data-index-bar
        />
      </span>
    </span>
    <!-- About the file in the focused tab; absent for any other tab. With the message gone and
         still too little room, the position is cut, so the rest is never pushed out of sight. -->
    <span
      v-if="fileStatus"
      class="flex min-w-0 items-center gap-4 whitespace-nowrap"
      data-status-file
    >
      <button
        type="button"
        class="min-w-0 cursor-pointer truncate rounded-sm tabular-nums outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
        data-status-item="position"
        @mousedown.prevent
        @click="runCommand(COMMAND_IDS.goToLine)"
      >
        {{ position }}
      </button>
      <Popover
        v-if="wordsText !== ''"
        v-model:open="statsOpen"
      >
        <PopoverTrigger as-child>
          <button
            type="button"
            class="shrink-0 cursor-pointer rounded-sm tabular-nums outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
            data-status-item="words"
            @mousedown.prevent
          >
            {{ wordsText }}
          </button>
        </PopoverTrigger>
        <PopoverContent
          v-if="stats !== null"
          side="top"
          align="end"
          :side-offset="8"
          class="w-60 p-3 text-xs select-none"
          data-stats-popover
          @close-auto-focus="restoreEditorFocus"
        >
          <div class="mb-2 font-medium text-foreground">Document Statistics</div>
          <dl class="flex flex-col gap-1">
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Words</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="words"
              >
                {{ number(stats.words) }}
              </dd>
            </div>
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Characters</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="chars"
              >
                {{ number(stats.chars) }}
              </dd>
            </div>
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Characters (no spaces)</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="chars-no-spaces"
              >
                {{ number(stats.charsNoSpaces) }}
              </dd>
            </div>
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Reading time</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="reading-time"
              >
                {{ formatReadingTime(stats.words) }}
              </dd>
            </div>
            <div class="my-1 border-t border-border/60" />
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Paragraphs</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="paragraphs"
              >
                {{ number(stats.paragraphs) }}
              </dd>
            </div>
            <div class="flex items-center justify-between gap-4">
              <dt class="text-muted-foreground">Headings</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="headings"
              >
                {{ number(stats.headings) }}
              </dd>
            </div>
            <div
              v-if="stats.tasks.total > 0"
              class="flex items-center justify-between gap-4"
            >
              <dt class="text-muted-foreground">Tasks</dt>
              <dd
                class="font-medium text-foreground tabular-nums"
                data-stat="tasks"
              >
                {{ `${number(stats.tasks.done)} / ${number(stats.tasks.total)}` }}
              </dd>
            </div>
          </dl>
        </PopoverContent>
      </Popover>
      <span
        v-for="fact in facts"
        :key="fact.name"
        class="shrink-0"
        :data-status-item="fact.name"
      >
        {{ fact.text }}
      </span>
    </span>
  </footer>
</template>
