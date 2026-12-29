<script setup lang="ts">
import { ChevronDown, ChevronRight, Link2, RefreshCw } from '@lucide/vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { baseName } from '@/features/tree/model'
import type { BrokenWorkspaceLink, Reference } from '@/platform'
import { activeTabId, relativePathOf, tabPath } from '@/workbench/tabMenu'
import {
  checkWorkspaceLinks,
  followActiveTab,
  linkHealthState,
  openBrokenLink,
  openOrphanFile,
  openReference,
  referencesMode,
  referencesState,
  setReferencesMode,
  toggleFollowActiveTab,
  watchLiveBacklinks,
} from './store'

onBeforeUnmount(watchLiveBacklinks())

const mode = computed(() => referencesMode.value)
const state = computed(() => referencesState.value)
const health = computed(() => linkHealthState.value)
const orphansOpen = ref(false)

const activeSavedPath = computed(() => {
  const tab = activeTabId()
  return tab === null ? null : tabPath(tab)
})

interface Group {
  readonly path: string
  readonly name: string
  readonly where: string
  readonly items: readonly Reference[]
}

interface BrokenGroup {
  readonly path: string
  readonly name: string
  readonly where: string
  readonly items: readonly BrokenWorkspaceLink[]
}

/** The references by file, in the order Rust listed them. */
const groups = computed<Group[]>(() => {
  const current = state.value
  if (current?.phase !== 'done') return []
  const byFile = new Map<string, Reference[]>()
  for (const reference of current.found.references) {
    const list = byFile.get(reference.path) ?? []
    list.push(reference)
    byFile.set(reference.path, list)
  }
  return [...byFile].map(([path, items]) => {
    const relative = relativePathOf(path)
    const name = baseName(relative)
    return { path, name, where: relative.slice(0, relative.length - name.length), items }
  })
})

const brokenGroups = computed<BrokenGroup[]>(() => {
  const current = health.value
  if (current?.phase !== 'done') return []
  const byFile = new Map<string, BrokenWorkspaceLink[]>()
  for (const item of current.health.broken) {
    const list = byFile.get(item.path) ?? []
    list.push(item)
    byFile.set(item.path, list)
  }
  return [...byFile].map(([path, items]) => {
    const relative = relativePathOf(path)
    const name = baseName(relative)
    return { path, name, where: relative.slice(0, relative.length - name.length), items }
  })
})

const orphanRows = computed(() => {
  const current = health.value
  if (current?.phase !== 'done') return []
  return current.health.orphans.map((path) => {
    const relative = relativePathOf(path)
    const name = baseName(relative)
    return { path, name, where: relative.slice(0, relative.length - name.length) }
  })
})

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`
}

const summary = computed(() => {
  const current = state.value
  if (current === null) {
    return followActiveTab.value && activeSavedPath.value === null
      ? 'No saved file active.'
      : 'Select a file to inspect backlinks.'
  }
  if (current.phase === 'searching') return 'Searching...'
  if (current.phase === 'failed') return current.message
  const { references, files } = current.found
  if (references.length === 0) return 'No file links to this one.'
  return `${plural(references.length, 'link', 'links')} in ${plural(files, 'file', 'files')}`
})

const healthSummary = computed(() => {
  const current = health.value
  if (current === null) return 'Run a workspace scan to check links.'
  if (current.phase === 'scanning') return 'Checking workspace links...'
  if (current.phase === 'failed') return current.message
  const { broken, orphans, scannedFiles } = current.health
  if (broken.length === 0 && orphans.length === 0) {
    return `All links valid across ${plural(scannedFiles, 'file', 'files')}.`
  }
  const parts: string[] = []
  if (broken.length > 0) {
    parts.push(
      `${plural(broken.length, 'broken link', 'broken links')} in ${plural(brokenGroups.value.length, 'file', 'files')}`,
    )
  } else {
    parts.push('No broken links')
  }
  if (orphans.length > 0) {
    parts.push(plural(orphans.length, 'orphan', 'orphans'))
  }
  return parts.join(' · ')
})
</script>

<template>
  <section
    aria-label="References"
    data-references
    class="flex min-h-0 flex-1 flex-col text-chrome"
  >
    <!-- Mode switcher + contextual action (Follow active tab / Refresh scan) -->
    <div
      class="flex shrink-0 items-center justify-between gap-1 border-b border-sidebar-border px-2 py-1.5 select-none"
    >
      <div
        role="tablist"
        aria-label="References view"
        class="flex items-center gap-0.5 rounded-sm bg-muted/60 p-0.5 text-xs"
      >
        <button
          type="button"
          role="tab"
          data-references-mode="backlinks"
          :aria-selected="mode === 'backlinks'"
          class="cursor-default rounded-xs px-2 py-0.5 transition-colors"
          :class="
            mode === 'backlinks'
              ? 'bg-background font-medium text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          "
          @click="setReferencesMode('backlinks')"
        >
          Backlinks
        </button>
        <button
          type="button"
          role="tab"
          data-references-mode="health"
          :aria-selected="mode === 'health'"
          class="cursor-default rounded-xs px-2 py-0.5 transition-colors"
          :class="
            mode === 'health'
              ? 'bg-background font-medium text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          "
          @click="setReferencesMode('health')"
        >
          Link Health
        </button>
      </div>

      <HoverHint
        v-if="mode === 'backlinks'"
        :text="followActiveTab ? 'Following active tab (click to pin)' : 'Follow active tab'"
        side="bottom"
      >
        <button
          type="button"
          data-references-follow
          aria-label="Follow active tab"
          :aria-pressed="followActiveTab"
          class="flex size-6 cursor-default items-center justify-center rounded-sm transition-colors"
          :class="
            followActiveTab
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:bg-accent/60 hover:text-accent-foreground'
          "
          @click="toggleFollowActiveTab"
        >
          <Link2
            class="size-3.5"
            :stroke-width="1.5"
          />
        </button>
      </HoverHint>

      <HoverHint
        v-else
        text="Re-run workspace link check"
        side="bottom"
      >
        <button
          type="button"
          data-link-health-refresh
          aria-label="Refresh workspace link check"
          class="flex size-6 cursor-default items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          @click="checkWorkspaceLinks()"
        >
          <RefreshCw
            class="size-3.5"
            :class="health?.phase === 'scanning' ? 'animate-spin' : ''"
            :stroke-width="1.5"
          />
        </button>
      </HoverHint>
    </div>

    <!-- Backlinks view -->
    <template v-if="mode === 'backlinks'">
      <div class="shrink-0 border-b border-sidebar-border px-3 py-2">
        <HoverHint
          v-if="state !== null"
          :text="state.target"
        >
          <div class="truncate font-medium">Links to {{ baseName(state.target) }}</div>
        </HoverHint>
        <div
          v-else
          class="truncate font-medium"
        >
          Backlinks
        </div>
        <div
          data-references-summary
          class="mt-0.5 text-xs"
          :class="state?.phase === 'failed' ? 'text-destructive' : 'text-muted-foreground'"
        >
          {{ summary }}
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none">
        <div
          v-for="group in groups"
          :key="group.path"
          data-references-file
        >
          <HoverHint :text="group.path">
            <div class="flex items-baseline gap-2 px-3 pt-2 pb-0.5 select-none">
              <span class="shrink-0 font-medium">{{ group.name }}</span>
              <span class="min-w-0 truncate text-xs text-muted-foreground">{{ group.where }}</span>
            </div>
          </HoverHint>
          <button
            v-for="reference in group.items"
            :key="`${String(reference.line)}:${String(reference.column)}`"
            type="button"
            data-reference
            :data-line="reference.line"
            class="flex w-full cursor-default items-baseline gap-2 py-0.5 pr-3 pl-6 text-left hover:bg-sidebar-accent/50 focus-visible:bg-sidebar-accent/50 focus-visible:outline-none"
            @click="openReference(reference)"
          >
            <span
              data-reference-line
              class="min-w-16 shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            >
              Line {{ reference.line }}:
            </span>
            <span class="min-w-0 truncate">{{ reference.text }}</span>
          </button>
        </div>
        <p
          v-if="state?.phase === 'done' && state.found.truncated"
          data-references-truncated
          class="px-3 py-2 text-xs text-muted-foreground"
        >
          Only the first links are listed; there are more.
        </p>
        <HoverHint
          v-if="state?.phase === 'done' && state.found.skipped.length > 0"
          :text="state.found.skipped.map((item) => `${item.path}: ${item.reason}`).join('\n')"
        >
          <p
            data-references-skipped
            class="px-3 py-2 text-xs text-muted-foreground"
          >
            {{ plural(state.found.skipped.length, 'file', 'files') }} could not be checked.
          </p>
        </HoverHint>
      </div>
    </template>

    <!-- Workspace Link Health view -->
    <template v-else>
      <div class="shrink-0 border-b border-sidebar-border px-3 py-2">
        <div class="truncate font-medium">Workspace Links</div>
        <div
          data-link-health-summary
          class="mt-0.5 text-xs"
          :class="health?.phase === 'failed' ? 'text-destructive' : 'text-muted-foreground'"
        >
          {{ healthSummary }}
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none">
        <div
          v-for="group in brokenGroups"
          :key="group.path"
          data-broken-file
        >
          <HoverHint :text="group.path">
            <div class="flex items-baseline gap-2 px-3 pt-2 pb-0.5 select-none">
              <span class="shrink-0 font-medium">{{ group.name }}</span>
              <span class="min-w-0 truncate text-xs text-muted-foreground">{{ group.where }}</span>
            </div>
          </HoverHint>
          <button
            v-for="item in group.items"
            :key="`${String(item.line)}:${String(item.column)}:${item.target}`"
            type="button"
            data-broken-link
            :data-line="item.line"
            class="flex w-full cursor-default flex-col gap-0.5 py-1 pr-3 pl-5 text-left hover:bg-sidebar-accent/50 focus-visible:bg-sidebar-accent/50 focus-visible:outline-none"
            @click="openBrokenLink(item)"
          >
            <div class="flex items-baseline gap-2">
              <span class="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                Line {{ item.line }}:
              </span>
              <span class="min-w-0 truncate">{{ item.target }}</span>
            </div>
            <span class="truncate text-xs text-destructive">{{ item.reason }}</span>
          </button>
        </div>

        <p
          v-if="health?.phase === 'done' && health.health.truncated"
          class="px-3 py-2 text-xs text-muted-foreground"
        >
          Only the first broken links are listed; there are more.
        </p>

        <!-- Collapsible Orphan .md files section -->
        <div
          v-if="health?.phase === 'done' && orphanRows.length > 0"
          class="mt-2 border-t border-sidebar-border"
        >
          <button
            type="button"
            data-orphans-toggle
            :aria-expanded="orphansOpen"
            class="flex w-full cursor-default items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase hover:bg-sidebar-accent/50 hover:text-foreground select-none"
            @click="orphansOpen = !orphansOpen"
          >
            <ChevronDown
              v-if="orphansOpen"
              class="size-3.5 shrink-0"
              :stroke-width="1.5"
            />
            <ChevronRight
              v-else
              class="size-3.5 shrink-0"
              :stroke-width="1.5"
            />
            <span>Orphan files ({{ orphanRows.length }})</span>
          </button>
          <div v-if="orphansOpen">
            <button
              v-for="row in orphanRows"
              :key="row.path"
              type="button"
              data-orphan-file
              class="flex w-full cursor-default items-baseline gap-2 py-1 pr-3 pl-7 text-left hover:bg-sidebar-accent/50 focus-visible:bg-sidebar-accent/50 focus-visible:outline-none"
              @click="openOrphanFile(row.path)"
            >
              <span class="shrink-0">{{ row.name }}</span>
              <span class="min-w-0 truncate text-xs text-muted-foreground">{{ row.where }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>
