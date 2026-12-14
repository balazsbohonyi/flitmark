<script setup lang="ts">
/**
 * The icon of a file, by file type (ISC-576): a symbol of the local sprite, so nothing loads from the
 * network, in the color of its hue (`styles/fileIcons.css`, ISC-1321). The tree, Ctrl+P and the tabs draw it.
 */
import { computed } from 'vue'
import '@/styles/fileIcons.css'
import { fileIconFor, fileIconHue } from './fileIcons'

const props = defineProps<{ name: string }>()

const id = computed(() => fileIconFor(props.name))
const hue = computed(() => fileIconHue(id.value))
const href = computed(() => `${import.meta.env.BASE_URL}file-icons.svg#${id.value}`)
</script>

<template>
  <svg
    class="size-4 shrink-0"
    :data-file-icon="id"
    :data-file-hue="hue"
    aria-hidden="true"
  >
    <use :href="href" />
  </svg>
</template>
