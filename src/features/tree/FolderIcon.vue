<script setup lang="ts">
/**
 * The icon of a folder row in Ctrl+P (ISC-1323): a symbol of the same local sprite as the file icons.
 * It has no hue of its own; it takes the color of the text around it. The tree draws no folder icon,
 * only the chevron.
 */
import { FOLDER_ICON } from './fileIcons'

const href = `${import.meta.env.BASE_URL}file-icons.svg#${FOLDER_ICON}`
</script>

<template>
  <svg
    class="size-4 shrink-0"
    data-folder-icon
    aria-hidden="true"
  >
    <use :href="href" />
  </svg>
</template>
