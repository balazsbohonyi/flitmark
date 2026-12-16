<script setup lang="ts">
import { computed } from 'vue'
import HoverHint from '@/components/HoverHint.vue'
import {
  MenubarLabel,
  MenubarSeparator,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
} from '@/components/ui/menubar'
import MenuLabel from './MenuLabel.vue'
import MenuRow from './MenuRow.vue'
import { pickByLetter } from './menuKeys'
import type { MenuEntry } from './menuModel'

/**
 * The lines of one dropdown, and of the submenus inside it. Items that are toggles share a column
 * for the checkmark, which every line of that dropdown then leaves room for, so labels line up.
 */
const { entries } = defineProps<{ entries: readonly MenuEntry[] }>()
const emit = defineEmits<{ select: [id: string] }>()

const reserve = computed(() =>
  entries.some((entry) => entry.kind === 'item' && entry.checked !== undefined),
)
</script>

<template>
  <template
    v-for="(entry, index) in entries"
    :key="entry.kind === 'item' ? entry.id : `${entry.kind}-${index}`"
  >
    <MenubarSeparator v-if="entry.kind === 'separator'" />
    <MenubarLabel
      v-else-if="entry.kind === 'heading'"
      :inset="reserve"
    >
      {{ entry.label }}
    </MenubarLabel>
    <MenubarSub v-else-if="entry.kind === 'submenu'">
      <MenubarSubTrigger
        :inset="reserve"
        class="whitespace-nowrap"
        :data-menu-sub="entry.label"
      >
        <MenuLabel
          :label="entry.label"
          :mnemonic="entry.mnemonic"
        />
      </MenubarSubTrigger>
      <MenubarSubContent
        class="max-w-96 min-w-56"
        data-menu-content
        @keydown.capture="pickByLetter($event, entry.items)"
      >
        <MenuItems
          :entries="entry.items"
          @select="emit('select', $event)"
        />
      </MenubarSubContent>
    </MenubarSub>
    <!-- Only a recent file has a hint (its folder), so only its row carries a tooltip. -->
    <HoverHint
      v-else-if="entry.detail"
      :text="`${entry.detail}/${entry.label}`"
      side="right"
    >
      <MenuRow
        :entry="entry"
        :reserve="reserve"
        @select="emit('select', $event)"
      />
    </HoverHint>
    <MenuRow
      v-else
      :entry="entry"
      :reserve="reserve"
      @select="emit('select', $event)"
    />
  </template>
</template>
