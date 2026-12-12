<script setup lang="ts">
import type { FontPreset } from '@/lib/fontPresets'

/**
 * What a font preset looks like: a heading, a line of prose with inline code, and a code block, set
 * in the preset's own fonts. It is a document surface, so its sizes are fixed pixels: the UI font
 * size (`ui.fontSize`) never reaches it (ISC-1199, and `ui-text-tokens` in scripts/check-arch.mjs
 * leaves this file out).
 */
defineProps<{ preset: FontPreset }>()
</script>

<template>
  <div
    class="mt-2 flex flex-1 flex-col rounded-md border border-border bg-background p-2.5 text-foreground"
    data-font-preset-specimen
  >
    <div
      class="truncate leading-snug font-semibold text-syntax-heading"
      :style="{ fontFamily: preset.heading.stack, fontSize: '16px' }"
      data-font-preset-heading
    >
      Markdown Notes
    </div>
    <p
      class="mt-1 leading-relaxed text-foreground"
      :style="{ fontFamily: preset.body.stack, fontSize: '14px' }"
      data-font-preset-body
    >
      Clear prose with
      <code
        class="rounded-sm border border-syntax-code-border bg-syntax-code-background px-0.5 text-syntax-code"
        :style="{
          fontFamily: preset.code.stack,
          fontSize: `${String(preset.inlineCodeScale)}em`,
        }"
        data-font-preset-inline-code
        >inline()</code
      >
      code.
    </p>
    <pre
      class="mt-2 overflow-hidden rounded-sm border border-syntax-code-border bg-syntax-code-background px-2 py-1.5 leading-snug text-syntax-code"
      :style="{ fontFamily: preset.code.stack, fontSize: '12px' }"
      data-font-preset-code-block
    ><code>const sum = (a, b) => a + b
return sum(1, 2) !== 0</code></pre>
  </div>
</template>
