<script setup lang="ts">
import { computed } from 'vue'
import type { Mnemonic } from './menuModel'

/**
 * A menu label with the letter that picks it underlined, as WebStorm does whenever the bar shows.
 * A label with no letter is drawn plain.
 */
const { label, mnemonic = undefined } = defineProps<{
  label: string
  mnemonic?: Mnemonic | undefined
}>()

const parts = computed(() =>
  mnemonic === undefined
    ? null
    : {
        before: label.slice(0, mnemonic.at),
        letter: label.slice(mnemonic.at, mnemonic.at + 1),
        after: label.slice(mnemonic.at + 1),
      },
)
</script>

<template>
  <span
    v-if="parts === null"
    class="whitespace-pre"
    >{{ label }}</span
  >
  <span
    v-else
    class="whitespace-pre"
    >{{ parts.before
    }}<span
      data-mnemonic
      class="underline underline-offset-2"
      >{{ parts.letter }}</span
    >{{ parts.after }}</span
  >
</template>
