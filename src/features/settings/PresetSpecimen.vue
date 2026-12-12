<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { codeSpans, type CodeSpan } from '@/editor/codeSpans'
import type { FontPreset } from '@/lib/fontPresets'

/**
 * What a font preset looks like, as a small card: a heading, a short paragraph with a piece of inline
 * code and a short TypeScript function, set in the preset's own fonts, sizes, line heights and heading
 * scale, the way the editor sets a document. It never scrolls: a preset big enough to push the code off
 * the bottom is cut there, and the card keeps its height. It is a document surface, so its sizes are
 * the preset's pixels: the UI font size (`ui.fontSize`) never reaches it (ISC-1199 and ISC-1213;
 * `ui-text-tokens` in scripts/check-arch.mjs leaves this file out). The code takes the colors of the
 * theme's syntax tokens through the editor's own highlight rules, so a theme switch recolors it at once.
 */
const props = defineProps<{ preset: FontPreset }>()

/** A TypeScript sample of 5 lines, none longer than 40 characters. */
const CODE = `function drying(coats: number): string {
  // Minutes the oil needs to dry.
  const minutes = coats * 20
  return \`\${minutes} min\`
}`

const spans = ref<readonly CodeSpan[]>([{ text: CODE, token: null }])

onMounted(() => {
  void codeSpans(CODE, 'sample.ts').then(
    (found) => {
      spans.value = found
    },
    () => undefined,
  )
})

const px = (value: number): string => `${String(Math.round(value * 100) / 100)}px`
const heading = (level: number): string =>
  px(props.preset.size * (props.preset.headingScale[level - 1] ?? 1))
const inlineCode = computed(() => ({
  fontFamily: props.preset.code.stack,
  fontSize: `${String(props.preset.inlineCodeScale)}em`,
}))
const INLINE_CODE =
  'rounded-sm border border-syntax-code-border bg-syntax-code-background px-0.5 text-syntax-code'
</script>

<template>
  <div
    class="mt-2 flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-background px-3 py-2.5 text-foreground"
    :style="{
      fontFamily: preset.body.stack,
      fontSize: px(preset.size),
      lineHeight: String(preset.lineHeight),
    }"
    data-font-preset-specimen
  >
    <div
      class="shrink-0 font-semibold text-syntax-heading"
      :style="{ fontFamily: preset.heading.stack, fontSize: heading(3), lineHeight: '1.25' }"
      data-font-preset-heading
      data-sample="h3"
    >
      Notes from the Workshop
    </div>
    <p
      class="mt-1.5 shrink-0"
      data-font-preset-body
    >
      One coat of oil, then wait. A call to
      <code
        :class="INLINE_CODE"
        :style="inlineCode"
        data-font-preset-inline-code
        >wait(20)</code
      >
      would have been enough.
    </p>
    <pre
      class="mt-2 shrink-0 rounded-sm border border-syntax-code-border bg-syntax-code-background px-3 py-2 break-words whitespace-pre-wrap text-syntax-code"
      :style="{
        fontFamily: preset.code.stack,
        fontSize: px(preset.codeSize),
        lineHeight: String(preset.codeLineHeight),
      }"
      data-font-preset-code-block
    ><code><template v-for="(span, at) in spans" :key="at"><span v-if="span.token !== null" :class="span.token === 'syntax-comment' ? 'italic' : ''" :style="{ color: `var(--${span.token})` }" :data-token="span.token">{{ span.text }}</span><template v-else>{{ span.text }}</template></template></code></pre>
  </div>
</template>
