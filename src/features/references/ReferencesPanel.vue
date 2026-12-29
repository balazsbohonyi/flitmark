<script setup lang="ts">
import { HeartPulse, Link2, LocateFixed, RefreshCw, Search, X } from '@lucide/vue'
import { computed, onBeforeUnmount, watch } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { baseName } from '@/features/tree/model'
import { workspaceRoots } from '@/features/tree/store'
import type { BrokenWorkspaceLink, Reference } from '@/platform'
import { activeTabId, relativePathOf, tabPath } from '@/workbench/tabMenu'
import { foldersInWorkspace, isUnderFolder, isUnderWorkspace, matchesWildcard } from './filter'
import {
  checkWorkspaceLinks,
  followActiveTab,
  healthFolderFilter,
  healthSearchQuery,
  healthWorkspaceFilter,
  linkHealthState,
  linkHealthTab,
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
const healthTab = computed(() => linkHealthTab.value)

const ALL_WORKSPACES = 'all'
const ALL_FOLDERS = '__all__'

const activeSavedPath = computed(() => {
  const tab = activeTabId()
  return tab === null ? null : tabPath(tab)
})

// Reset workspace filter if the selected root was removed from the workspace.
watch(workspaceRoots, (roots) => {
  if (
    healthWorkspaceFilter.value !== ALL_WORKSPACES &&
    !roots.includes(healthWorkspaceFilter.value)
  ) {
    healthWorkspaceFilter.value = ALL_WORKSPACES
    healthFolderFilter.value = ''
  }
})

// Reset folder filter whenever the workspace selection changes.
watch(healthWorkspaceFilter, () => {
  healthFolderFilter.value = ''
})

const workspaceOptions = computed(() =>
  workspaceRoots.value.map((root) => ({
    root,
    label: baseName(root) || root,
  })),
)

const availableFolders = computed(() => {
  const root = healthWorkspaceFilter.value
  const current = health.value
  if (root === ALL_WORKSPACES || current?.phase !== 'done') return []
  const allPaths = [...current.health.broken.map((item) => item.path), ...current.health.orphans]
  return foldersInWorkspace(allPaths, root)
})

const folderSelectValue = computed({
  get: () => (healthFolderFilter.value === '' ? ALL_FOLDERS : healthFolderFilter.value),
  set: (value: string) => {
    healthFolderFilter.value = value === ALL_FOLDERS ? '' : value
  },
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

function matchesScope(path: string): boolean {
  const ws = healthWorkspaceFilter.value
  if (ws !== ALL_WORKSPACES) {
    if (!isUnderWorkspace(path, ws)) return false
    if (healthFolderFilter.value !== '' && !isUnderFolder(path, ws, healthFolderFilter.value)) {
      return false
    }
  }
  return true
}

const filteredBroken = computed<readonly BrokenWorkspaceLink[]>(() => {
  const current = health.value
  if (current?.phase !== 'done') return []
  const query = healthSearchQuery.value
  return current.health.broken.filter((item) => {
    if (!matchesScope(item.path)) return false
    if (query.trim() === '') return true
    const relative = relativePathOf(item.path)
    return matchesWildcard(relative, query) || matchesWildcard(item.target, query)
  })
})

const brokenGroups = computed<BrokenGroup[]>(() => {
  const byFile = new Map<string, BrokenWorkspaceLink[]>()
  for (const item of filteredBroken.value) {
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
  const query = healthSearchQuery.value
  return current.health.orphans
    .filter((path) => {
      if (!matchesScope(path)) return false
      if (query.trim() === '') return true
      return matchesWildcard(relativePathOf(path), query)
    })
    .map((path) => {
      const relative = relativePathOf(path)
      const name = baseName(relative)
      return { path, name, where: relative.slice(0, relative.length - name.length) }
    })
})

const hasActiveFilter = computed(
  () =>
    healthWorkspaceFilter.value !== ALL_WORKSPACES ||
    healthFolderFilter.value !== '' ||
    healthSearchQuery.value.trim() !== '',
)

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
  const brokenCount = filteredBroken.value.length
  const orphanCount = orphanRows.value.length
  if (brokenCount === 0 && orphanCount === 0) {
    return hasActiveFilter.value
      ? 'No results match the current filter.'
      : `All links valid across ${plural(current.health.scannedFiles, 'file', 'files')}.`
  }
  const parts: string[] = []
  if (brokenCount > 0) {
    parts.push(
      `${plural(brokenCount, 'broken link', 'broken links')} in ${plural(brokenGroups.value.length, 'file', 'files')}`,
    )
  } else {
    parts.push('No broken links')
  }
  if (orphanCount > 0) {
    parts.push(plural(orphanCount, 'orphan', 'orphans'))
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
    <!-- Mode switcher tabs (with icons) + contextual action (Follow active tab / Refresh scan) -->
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
          class="flex cursor-default items-center gap-1 rounded-xs px-2 py-0.5 transition-colors"
          :class="
            mode === 'backlinks'
              ? 'bg-background font-medium text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          "
          @click="setReferencesMode('backlinks')"
        >
          <Link2
            class="size-3 shrink-0"
            :stroke-width="1.75"
          />
          <span>Backlinks</span>
        </button>
        <button
          type="button"
          role="tab"
          data-references-mode="health"
          :aria-selected="mode === 'health'"
          class="flex cursor-default items-center gap-1 rounded-xs px-2 py-0.5 transition-colors"
          :class="
            mode === 'health'
              ? 'bg-background font-medium text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'
          "
          @click="setReferencesMode('health')"
        >
          <HeartPulse
            class="size-3 shrink-0"
            :stroke-width="1.75"
          />
          <span>Link Health</span>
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
          <LocateFixed
            class="size-3.5"
            :stroke-width="1.75"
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

      <!-- Workspace + in-workspace Folder + wildcard search filters -->
      <div class="flex shrink-0 flex-col gap-1.5 border-b border-sidebar-border px-2.5 py-2">
        <div
          v-if="workspaceOptions.length > 0"
          class="flex flex-col gap-1.5"
        >
          <Select v-model="healthWorkspaceFilter">
            <SelectTrigger
              size="sm"
              class="w-full text-xs"
              aria-label="Filter by workspace"
              data-health-workspace
            >
              <SelectValue placeholder="All Workspaces" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem :value="ALL_WORKSPACES">All Workspaces</SelectItem>
              <SelectItem
                v-for="ws in workspaceOptions"
                :key="ws.root"
                :value="ws.root"
              >
                {{ ws.label }}
              </SelectItem>
            </SelectContent>
          </Select>

          <Select
            v-if="healthWorkspaceFilter !== ALL_WORKSPACES"
            v-model="folderSelectValue"
            :disabled="availableFolders.length === 0"
          >
            <SelectTrigger
              size="sm"
              class="w-full text-xs"
              aria-label="Filter by folder"
              data-health-folder
            >
              <SelectValue placeholder="All Folders" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem :value="ALL_FOLDERS">All Folders</SelectItem>
              <SelectItem
                v-for="folder in availableFolders"
                :key="folder"
                :value="folder"
              >
                {{ folder }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="relative flex items-center">
          <Search
            class="pointer-events-none absolute left-2 size-3.5 text-muted-foreground"
            :stroke-width="1.5"
          />
          <input
            v-model="healthSearchQuery"
            type="text"
            aria-label="Filter files"
            placeholder="Filter files (* and ?)"
            data-health-search
            class="h-7 w-full rounded-md border border-input bg-transparent pr-6 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
          />
          <button
            v-if="healthSearchQuery !== ''"
            type="button"
            aria-label="Clear filter"
            data-health-search-clear
            class="absolute right-1 flex size-5 cursor-default items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            @click="healthSearchQuery = ''"
          >
            <X
              class="size-3"
              :stroke-width="1.75"
            />
          </button>
        </div>
      </div>

      <!-- Sub-tabs: Broken Links / Orphan Files -->
      <div
        role="tablist"
        aria-label="Link health section"
        class="grid shrink-0 grid-cols-2 border-b border-sidebar-border text-xs select-none"
      >
        <button
          type="button"
          role="tab"
          data-health-tab="broken"
          :aria-selected="healthTab === 'broken'"
          class="flex cursor-default items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 font-medium transition-colors"
          :class="
            healthTab === 'broken'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          "
          @click="linkHealthTab = 'broken'"
        >
          <span>Broken Links</span>
          <span
            data-health-count="broken"
            class="tabular-nums text-muted-foreground"
          >
            ({{ filteredBroken.length }})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          data-health-tab="orphans"
          :aria-selected="healthTab === 'orphans'"
          class="flex cursor-default items-center justify-center gap-1.5 border-b-2 px-2 py-1.5 font-medium transition-colors"
          :class="
            healthTab === 'orphans'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          "
          @click="linkHealthTab = 'orphans'"
        >
          <span>Orphan Files</span>
          <span
            data-health-count="orphans"
            class="tabular-nums text-muted-foreground"
          >
            ({{ orphanRows.length }})
          </span>
        </button>
      </div>

      <!-- Scrollable active sub-tab list -->
      <div class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-none">
        <template v-if="healthTab === 'broken'">
          <div
            v-for="group in brokenGroups"
            :key="group.path"
            data-broken-file
          >
            <HoverHint :text="group.path">
              <div class="flex items-baseline gap-2 px-3 pt-2 pb-0.5 select-none">
                <span class="shrink-0 font-medium">{{ group.name }}</span>
                <span class="min-w-0 truncate text-xs text-muted-foreground">{{
                  group.where
                }}</span>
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
            v-if="health?.phase === 'done' && brokenGroups.length === 0"
            data-broken-empty
            class="px-3 py-3 text-xs text-muted-foreground"
          >
            {{
              hasActiveFilter
                ? 'No broken links match the current filter.'
                : 'No broken links found.'
            }}
          </p>
          <p
            v-if="health?.phase === 'done' && health.health.truncated"
            class="px-3 py-2 text-xs text-muted-foreground"
          >
            Only the first broken links are listed; there are more.
          </p>
        </template>

        <template v-else>
          <button
            v-for="row in orphanRows"
            :key="row.path"
            type="button"
            data-orphan-file
            class="flex w-full cursor-default items-baseline gap-2 py-1 pr-3 pl-3 text-left hover:bg-sidebar-accent/50 focus-visible:bg-sidebar-accent/50 focus-visible:outline-none"
            @click="openOrphanFile(row.path)"
          >
            <span class="shrink-0 font-medium">{{ row.name }}</span>
            <span class="min-w-0 truncate text-xs text-muted-foreground">{{ row.where }}</span>
          </button>
          <p
            v-if="health?.phase === 'done' && orphanRows.length === 0"
            data-orphans-empty
            class="px-3 py-3 text-xs text-muted-foreground"
          >
            {{
              hasActiveFilter
                ? 'No orphan files match the current filter.'
                : 'No orphan files found.'
            }}
          </p>
        </template>
      </div>
    </template>
  </section>
</template>
