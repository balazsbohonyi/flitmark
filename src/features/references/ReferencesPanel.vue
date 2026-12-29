<script setup lang="ts">
import {
  Folder,
  FolderOpen,
  HeartPulse,
  Link2,
  LocateFixed,
  RefreshCw,
  Search,
  X,
} from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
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
import { getHost, type BrokenWorkspaceLink, type Reference } from '@/platform'
import { reportError } from '@/shell/toasts'
import { activeTabId, relativePathOf, tabPath } from '@/workbench/tabMenu'
import { tabRecord } from '@/workbench/store'
import {
  isUnderFolder,
  isUnderWorkspace,
  joinWorkspacePath,
  matchesWildcard,
  relativeInsideWorkspace,
  splitFolderInput,
} from './filter'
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
const MAX_FOLDER_SUGGESTIONS = 50

const activeSavedPath = computed(() => {
  const tab = activeTabId()
  return tab === null ? null : tabPath(tab)
})

const activeTabIsNonMarkdown = computed(() => {
  const tab = activeTabId()
  if (tab === null) return false
  return tabRecord(tab)?.kind !== 'markdown'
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

const folderInputEl = ref<HTMLInputElement | null>(null)
const folderOpen = ref(false)
const folderSuggestions = ref<readonly string[]>([])
const folderActiveIndex = ref(0)
let folderListToken = 0

async function refreshFolderSuggestions(): Promise<void> {
  const root = healthWorkspaceFilter.value
  if (root === ALL_WORKSPACES) {
    folderSuggestions.value = []
    return
  }
  const token = ++folderListToken
  const { parent, prefix } = splitFolderInput(healthFolderFilter.value)
  const dirPath = joinWorkspacePath(root, parent)
  try {
    const host = await getHost()
    const entries = await host.listDir(dirPath)
    if (token !== folderListToken) return
    const lowerPrefix = prefix.toLowerCase()
    const matches = entries
      .filter(
        (entry) =>
          entry.kind === 'folder' &&
          (lowerPrefix === '' || entry.name.toLowerCase().startsWith(lowerPrefix)),
      )
      .map((entry) => (parent === '' ? entry.name : `${parent}/${entry.name}`))
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .slice(0, MAX_FOLDER_SUGGESTIONS)
    folderSuggestions.value = matches
    folderActiveIndex.value = 0
  } catch {
    if (token === folderListToken) folderSuggestions.value = []
  }
}

watch(healthFolderFilter, () => {
  if (folderOpen.value) void refreshFolderSuggestions()
})

function onFolderFocus(): void {
  folderOpen.value = true
  void refreshFolderSuggestions()
}

function onFolderBlur(): void {
  folderOpen.value = false
}

function selectFolderSuggestion(relFolder: string): void {
  healthFolderFilter.value = `${relFolder}/`
  folderOpen.value = true
  void refreshFolderSuggestions()
  folderInputEl.value?.focus()
}

function onFolderKeydown(event: KeyboardEvent): void {
  const list = folderSuggestions.value
  if (event.key === 'Escape') {
    if (folderOpen.value) {
      event.preventDefault()
      event.stopPropagation()
      folderOpen.value = false
    }
    return
  }
  if (!folderOpen.value || list.length === 0) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    folderActiveIndex.value = (folderActiveIndex.value + 1) % list.length
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    folderActiveIndex.value = (folderActiveIndex.value - 1 + list.length) % list.length
    return
  }
  if (event.key === 'Enter' || event.key === 'Tab') {
    const picked = list[folderActiveIndex.value]
    if (picked !== undefined) {
      event.preventDefault()
      selectFolderSuggestion(picked)
    }
  }
}

async function browseWorkspaceFolder(): Promise<void> {
  const root = healthWorkspaceFilter.value
  if (root === ALL_WORKSPACES) return
  try {
    const host = await getHost()
    const startDir =
      healthFolderFilter.value.trim() === ''
        ? root
        : joinWorkspacePath(root, healthFolderFilter.value)
    const picked = await host.selectFolder(startDir)
    if (picked === null) return
    const rel = relativeInsideWorkspace(picked, root)
    if (rel === null) {
      reportError('Selected folder is outside the chosen workspace.')
      return
    }
    healthFolderFilter.value = rel
    folderOpen.value = false
  } catch (error) {
    reportError(error instanceof Error ? error.message : String(error))
  }
}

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
      <div
        v-if="activeTabIsNonMarkdown"
        data-backlinks-non-markdown
        class="px-3 py-4 text-xs text-muted-foreground"
      >
        Backlinks are available for Markdown files only.
      </div>
      <template v-else>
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
                <span class="min-w-0 truncate text-xs text-muted-foreground">{{
                  group.where
                }}</span>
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

          <div
            v-if="healthWorkspaceFilter !== ALL_WORKSPACES"
            class="relative"
          >
            <div class="relative flex items-center">
              <Folder
                class="pointer-events-none absolute left-2 size-3.5 text-muted-foreground"
                :stroke-width="1.5"
              />
              <input
                ref="folderInputEl"
                v-model="healthFolderFilter"
                type="text"
                role="combobox"
                aria-label="Filter by folder"
                aria-autocomplete="list"
                :aria-expanded="folderOpen && folderSuggestions.length > 0"
                placeholder="Folder path (e.g. docs/)"
                data-health-folder
                class="h-7 w-full rounded-md border border-input bg-transparent pl-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
                :class="healthFolderFilter !== '' ? 'pr-12' : 'pr-7'"
                @focus="onFolderFocus"
                @blur="onFolderBlur"
                @keydown="onFolderKeydown"
              />
              <button
                v-if="healthFolderFilter !== ''"
                type="button"
                aria-label="Clear folder filter"
                data-health-folder-clear
                class="absolute right-6 flex size-5 cursor-default items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                @mousedown.prevent
                @click="healthFolderFilter = ''"
              >
                <X
                  class="size-3"
                  :stroke-width="1.75"
                />
              </button>
              <HoverHint text="Browse folder">
                <button
                  type="button"
                  aria-label="Browse folder"
                  data-health-folder-browse
                  class="absolute right-1 flex size-5 cursor-default items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  @mousedown.prevent
                  @click="browseWorkspaceFolder"
                >
                  <FolderOpen
                    class="size-3.5"
                    :stroke-width="1.75"
                  />
                </button>
              </HoverHint>
            </div>

            <div
              v-if="folderOpen && folderSuggestions.length > 0"
              role="listbox"
              aria-label="Folder suggestions"
              data-health-folder-suggestions
              class="absolute right-0 left-0 z-50 mt-1 max-h-48 overflow-y-auto rounded-md border border-border bg-popover p-1 text-xs text-popover-foreground shadow-md"
            >
              <button
                v-for="(folder, idx) in folderSuggestions"
                :key="folder"
                type="button"
                role="option"
                :aria-selected="idx === folderActiveIndex"
                :data-folder-suggestion="folder"
                class="flex w-full cursor-default items-center gap-1.5 rounded-sm px-2 py-1 text-left"
                :class="
                  idx === folderActiveIndex
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-accent hover:text-accent-foreground'
                "
                @mousedown.prevent="selectFolderSuggestion(folder)"
              >
                <Folder
                  class="size-3 shrink-0 text-muted-foreground"
                  :stroke-width="1.5"
                />
                <span class="truncate">{{ folder }}/</span>
              </button>
            </div>
          </div>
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
            class="rounded-full bg-muted px-1.5 py-px text-[length:var(--text-micro)] leading-none tabular-nums text-muted-foreground"
          >
            {{ filteredBroken.length }}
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
            class="rounded-full bg-muted px-1.5 py-px text-[length:var(--text-micro)] leading-none tabular-nums text-muted-foreground"
          >
            {{ orphanRows.length }}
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
