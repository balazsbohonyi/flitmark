<script setup lang="ts">
/**
 * The heading of a sub-group on the Settings screen: Interface, Fonts, Window and Themes in
 * Appearance, the color groups of the theme Sheet, and the groups of the Keyboard page. One component so every sub-group looks
 * the same and takes the theme's `--primary`, which is what sets it apart from a page title and a
 * row label. `level` 2 is a group of rows, 3 a group inside one; `first` trims the space above the
 * first heading of a page, which sits right under the page title. `flush` takes the margins off, for a
 * heading that shares a row with something else (the Themes heading and New theme).
 */
withDefaults(defineProps<{ level?: 2 | 3; first?: boolean; flush?: boolean }>(), {
  level: 2,
  first: false,
  flush: false,
})
</script>

<template>
  <component
    :is="level === 2 ? 'h2' : 'h3'"
    class="font-semibold text-primary"
    :class="
      flush
        ? level === 2
          ? 'text-base'
          : 'text-sm'
        : level === 2
          ? ['mb-1 text-base', first ? 'mt-4' : 'mt-10']
          : 'mb-1 text-sm'
    "
    data-sub-group-heading
  >
    <slot />
  </component>
</template>
