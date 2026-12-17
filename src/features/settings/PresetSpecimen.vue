<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { codeSpans, type CodeSpan } from '@/editor/codeSpans'
import { familyStack } from '@/editor/documentFonts'
import {
  applyDensity,
  inlineCodeScaleFor,
  resolveFontMetrics,
  type FontDensity,
  type FontPreset,
  type FontSettingsInput,
} from '@/lib/fontPresets'

/**
 * What a font preset looks like, as a small card, with the kind of text a developer writes: a heading,
 * a paragraph with a piece of inline code, a second one with a link in it, a short test in
 * TypeScript, a third paragraph and a list, set in the preset's own fonts, sizes, line heights and
 * heading scale, with an empty line after the heading and after each block (ISC-1273, ISC-1274), the
 * way the editor sets a document. There is more text than a full HD window shows, so the card is full
 * down to its bottom edge there (ISC-1288), and it scrolls for the rest (ISC-1290): its scrollbar
 * thumb is hidden at rest and shows only while the text scrolls, like the preset list's. It is a document
 * surface, so its sizes are the preset's pixels: the UI font size (`ui.fontSize`) never reaches it
 * (ISC-1199 and ISC-1213; `ui-text-tokens` in scripts/check-arch.mjs leaves this file out). The code
 * takes the colors of the theme's syntax tokens through the editor's own highlight rules, so a theme
 * switch recolors it at once. When `fonts` is passed, effective metrics and stacks come from
 * `resolveFontMetrics(fonts, preset).effective`, `familyStack` and `inlineCodeScaleFor`, applying user
 * overrides first and Comfort/Compact density after, live, just like `documentFontVariables` (ISC-1440).
 * Without `fonts`, it falls back to `applyDensity(preset, density)` and the preset's own stacks (ISC-1260).
 */
const props = defineProps<{
  preset: FontPreset
  density: FontDensity
  fonts?: Readonly<FontSettingsInput>
}>()

const metrics = computed(() =>
  props.fonts !== undefined
    ? resolveFontMetrics(props.fonts, props.preset).effective
    : applyDensity(props.preset, props.density),
)
const bodyFamily = computed(() =>
  props.fonts !== undefined
    ? familyStack('body', props.fonts.body, props.preset)
    : props.preset.body.stack,
)
const headingFamily = computed(() =>
  props.fonts !== undefined
    ? familyStack('heading', props.fonts.heading, props.preset)
    : props.preset.heading.stack,
)
const codeFamily = computed(() =>
  props.fonts !== undefined
    ? familyStack('code', props.fonts.code, props.preset)
    : props.preset.code.stack,
)

/** A TypeScript sample of 4 lines, none longer than 40 characters. */
const CODE = `async function load(id: number) {
  // Retries twice before it gives up.
  return await fetchOk('/users', id, 3)
}`

/** The items of the list at the end. */
const STEPS = [
  'Read the first error, not the last',
  'Change one thing at a time',
  'Delete the debug logging before you push',
  'Run the whole suite once more',
  'Ask for a second pair of eyes',
  'Write the test before the fix',
]

const spans = ref<readonly CodeSpan[]>([{ text: CODE, token: null }])

/** True for a moment after the card scrolls: the scrollbar thumb shows only then (ISC-1290). */
const scrolling = ref(false)
let scrollTimer: ReturnType<typeof setTimeout> | undefined

function onScroll(): void {
  scrolling.value = true
  if (scrollTimer !== undefined) clearTimeout(scrollTimer)
  scrollTimer = setTimeout(() => {
    scrolling.value = false
    scrollTimer = undefined
  }, 800)
}

onBeforeUnmount(() => {
  if (scrollTimer !== undefined) clearTimeout(scrollTimer)
})

onMounted(() => {
  void codeSpans(CODE, 'sample.ts').then(
    (found) => {
      spans.value = found
    },
    () => undefined,
  )
})

const px = (value: number): string => `${String(Math.round(value * 100) / 100)}px`
/** One empty line of the body: the space the card leaves after its heading and after each paragraph (ISC-1273). */
const gap = computed(() => px(metrics.value.size * metrics.value.lineHeight))
const heading = (level: number): string =>
  px(metrics.value.size * (metrics.value.headingScale[level - 1] ?? 1))
const inlineCode = computed(() => ({
  fontFamily: codeFamily.value,
  fontSize: `${String(props.fonts !== undefined ? inlineCodeScaleFor(props.preset, props.fonts.body) : props.preset.inlineCodeScale)}em`,
}))
const INLINE_CODE =
  'rounded-sm border border-syntax-code-border bg-syntax-code-background px-0.5 text-syntax-code'
</script>

<template>
  <div
    class="mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-md border border-border bg-background px-3 py-2.5 text-foreground"
    :style="{
      fontFamily: bodyFamily,
      fontSize: px(metrics.size),
      lineHeight: String(metrics.lineHeight),
    }"
    :data-scrolling="scrolling ? 'true' : undefined"
    data-font-preset-specimen
    @scroll="onScroll"
  >
    <div
      class="shrink-0 font-semibold text-syntax-heading"
      :style="{ fontFamily: headingFamily, fontSize: heading(3), lineHeight: '1.25' }"
      data-font-preset-heading
      data-sample="h3"
    >
      Debugging a flaky test
    </div>
    <p
      class="shrink-0"
      :style="{ marginTop: gap }"
      data-font-preset-body
    >
      A test that fails one run in twenty is worth fixing today. Skipping it teaches the team to
      ignore a red build. Loop it with
      <code
        :class="INLINE_CODE"
        :style="inlineCode"
        data-font-preset-inline-code
        >--repeat 50</code
      >, and read the first error.
    </p>
    <p
      class="shrink-0"
      :style="{ marginTop: gap }"
      data-font-preset-second
    >
      Keep the notes in the
      <span
        class="text-syntax-link underline decoration-1 underline-offset-2"
        data-font-preset-link
        >issue thread</span
      >.
    </p>
    <pre
      class="shrink-0 rounded-sm border border-syntax-code-border bg-syntax-code-background px-3 py-2 break-words whitespace-pre-wrap text-syntax-code"
      :style="{
        marginTop: gap,
        fontFamily: codeFamily,
        fontSize: px(metrics.codeSize),
        lineHeight: String(metrics.codeLineHeight),
      }"
      data-font-preset-code-block
    ><code><template v-for="(span, at) in spans" :key="at"><span v-if="span.token !== null" :class="span.token === 'syntax-comment' ? 'italic' : ''" :style="{ color: `var(--${span.token})` }" :data-token="span.token">{{ span.text }}</span><template v-else>{{ span.text }}</template></template></code></pre>
    <p
      class="shrink-0"
      :style="{ marginTop: gap }"
      data-font-preset-third
    >
      A fix is done when the test fails before the change and passes after it. Keep the commit
      small, and say why in the message, not what.
    </p>
    <ul
      class="shrink-0 list-disc pl-6"
      :style="{ marginTop: gap }"
      data-font-preset-list
    >
      <li
        v-for="step in STEPS"
        :key="step"
      >
        {{ step }}
      </li>
    </ul>
  </div>
</template>
