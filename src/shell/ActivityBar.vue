<script setup lang="ts">
import { Folder, Link2, ListTree, Search } from '@lucide/vue'
import { computed, type Component } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import { referencesState } from '@/features/references/store'
import {
  showSidebar,
  sidebarPanel,
  sidebarVisible,
  toggleSidebar,
  type SidebarPanel,
} from '@/workbench/sidebar'

interface ActivityItem {
  readonly id: SidebarPanel
  readonly label: string
  readonly icon: Component
}

const PERMANENT_ITEMS: readonly ActivityItem[] = [
  { id: 'folders', label: 'Folders', icon: Folder },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'outline', label: 'Outline', icon: ListTree },
]

const REFERENCES_ITEM: ActivityItem = {
  id: 'references',
  label: 'References',
  icon: Link2,
}

const items = computed<readonly ActivityItem[]>(() =>
  referencesState.value === null ? PERMANENT_ITEMS : [...PERMANENT_ITEMS, REFERENCES_ITEM],
)

// Lucide has no bold variants, so the line weight carries the active state (no left bar).
const ACTIVE_STROKE = 2
const INACTIVE_STROKE = 1.75

function isActive(id: SidebarPanel): boolean {
  return sidebarVisible.value && sidebarPanel.value === id
}

function onSelect(id: SidebarPanel): void {
  if (isActive(id)) {
    toggleSidebar()
    return
  }
  showSidebar(id)
}
</script>

<template>
  <nav
    aria-label="Activity bar"
    data-activity-bar
    class="flex w-10 shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar py-1.5 text-sidebar-foreground select-none"
  >
    <HoverHint
      v-for="item in items"
      :key="item.id"
      :text="item.label"
      side="right"
    >
      <button
        type="button"
        :data-sidebar-tab="item.id"
        :aria-label="item.label"
        :aria-pressed="isActive(item.id)"
        class="flex size-8 cursor-default items-center justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        :class="
          isActive(item.id)
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-muted-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
        "
        @click="onSelect(item.id)"
      >
        <component
          :is="item.icon"
          class="size-4"
          :stroke-width="isActive(item.id) ? ACTIVE_STROKE : INACTIVE_STROKE"
        />
      </button>
    </HoverHint>
  </nav>
</template>
