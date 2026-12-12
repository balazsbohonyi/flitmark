<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { codeSpans, type CodeSpan } from '@/editor/codeSpans'
import type { FontPreset } from '@/lib/fontPresets'

/**
 * What a font preset looks like: a page of a short note, set in the preset's own fonts, sizes, line
 * heights and heading scale, the way the editor sets a document. It is a document surface, so its
 * sizes are the preset's pixels: the UI font size (`ui.fontSize`) never reaches it (ISC-1199 and
 * ISC-1213; `ui-text-tokens` in scripts/check-arch.mjs leaves this file out). The code takes the
 * colors of the theme's syntax tokens through the editor's own highlight rules, so a theme switch
 * recolors it at once.
 */
const props = defineProps<{ preset: FontPreset }>()

/** A TypeScript sample of 19 lines, none longer than 40 characters. */
const CODE = `interface Shelf {
  name: string
  width: number
  coats: number
}

const shelves: Shelf[] = [
  { name: 'Oak', width: 90, coats: 2 },
  { name: 'Pine', width: 60, coats: 3 },
]

// Minutes the oil needs to dry.
function drying(s: Shelf): number {
  return s.coats * 20
}

for (const shelf of shelves) {
  console.log(shelf.name, drying(shelf))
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
    class="mt-2 flex flex-1 flex-col overflow-hidden rounded-md border border-border bg-background px-4 py-3 text-foreground"
    :style="{
      fontFamily: preset.body.stack,
      fontSize: px(preset.size),
      lineHeight: String(preset.lineHeight),
    }"
    data-font-preset-specimen
  >
    <div
      class="font-semibold text-syntax-heading"
      :style="{ fontFamily: preset.heading.stack, fontSize: heading(1), lineHeight: '1.25' }"
      data-font-preset-heading
      data-sample="h1"
    >
      Notes from the Workshop
    </div>
    <p
      class="mt-2"
      data-font-preset-body
    >
      I spent the <strong>whole morning</strong> sanding an old oak shelf, and <em>nothing</em> else
      mattered until the grain felt smooth. The
      <a
        class="text-syntax-link underline underline-offset-2"
        href="#"
        tabindex="-1"
        @click.prevent
        >plan</a
      >
      was simple: one coat of oil, then wait. A call to
      <code
        :class="INLINE_CODE"
        :style="inlineCode"
        data-font-preset-inline-code
        >wait(20)</code
      >
      would have been enough.
    </p>
    <p class="mt-2">
      Small projects teach patience. Measure twice, cut once, and write down what went wrong while
      it is still fresh.
    </p>
    <div
      class="mt-3 font-semibold text-syntax-heading"
      :style="{ fontFamily: preset.heading.stack, fontSize: heading(2), lineHeight: '1.3' }"
      data-sample="h2"
    >
      What I Need Next
    </div>
    <ul class="mt-1 list-disc pl-6">
      <li>Walnut oil and clean rags</li>
      <li>A flat table, free of dust</li>
      <li>One more hour of daylight</li>
    </ul>
    <pre
      class="mt-3 rounded-sm border border-syntax-code-border bg-syntax-code-background px-3 py-2 break-words whitespace-pre-wrap text-syntax-code"
      :style="{
        fontFamily: preset.code.stack,
        fontSize: px(preset.codeSize),
        lineHeight: String(preset.codeLineHeight),
      }"
      data-font-preset-code-block
    ><code><template v-for="(span, at) in spans" :key="at"><span v-if="span.token !== null" :class="span.token === 'syntax-comment' ? 'italic' : ''" :style="{ color: `var(--${span.token})` }" :data-token="span.token">{{ span.text }}</span><template v-else>{{ span.text }}</template></template></code></pre>
  </div>
</template>
