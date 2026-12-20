<script setup lang="ts">
import { MenubarCheckboxItem, MenubarItem, MenubarShortcut } from '@/components/ui/menubar'
import MenuLabel from './MenuLabel.vue'
import type { MenuItem } from './menuModel'

/**
 * One item of a dropdown: a checkable row for a toggle, a plain one otherwise. `reserve` leaves the
 * checkmark column free on a plain row, so its label lines up with the toggles around it.
 */
defineProps<{ entry: MenuItem; reserve: boolean }>()
const emit = defineEmits<{ select: [id: string] }>()
</script>

<template>
  <MenubarCheckboxItem
    v-if="entry.checked !== undefined"
    class="whitespace-nowrap"
    :model-value="entry.checked"
    :disabled="entry.disabled ?? false"
    :data-menu-item="entry.id"
    @select="emit('select', entry.id)"
  >
    <MenuLabel
      :label="entry.label"
      :mnemonic="entry.mnemonic"
    />
    <MenubarShortcut
      v-if="entry.shortcut"
      class="relative top-[0.75px] pl-6"
    >
      {{ entry.shortcut }}
    </MenubarShortcut>
  </MenubarCheckboxItem>
  <MenubarItem
    v-else
    class="whitespace-nowrap"
    :inset="reserve"
    :disabled="entry.disabled ?? false"
    :data-menu-item="entry.id"
    @select="emit('select', entry.id)"
  >
    <MenuLabel
      :label="entry.label"
      :mnemonic="entry.mnemonic"
    />
    <MenubarShortcut
      v-if="entry.shortcut"
      class="relative top-[0.75px] pl-6"
    >
      {{ entry.shortcut }}
    </MenubarShortcut>
    <span
      v-else-if="entry.detail"
      class="relative top-[0.75px] ml-auto max-w-64 min-w-0 truncate pl-3 text-xs text-muted-foreground"
    >
      {{ entry.detail }}
    </span>
  </MenubarItem>
</template>
