<script setup lang="ts">
/**
 * A theme drawn as a small app, with bars where the text would be: the title bar, a sidebar with
 * rows (one selected), a tab strip with an active tab, a pane with a heading, text, a code block
 * and a link, an accent dot, and the status bar. It holds no text. Each bar is painted with the
 * resolved color of the theme token it stands for (`colors`, from `effectiveTokens`), not with the
 * live token classes: the theme drawn is usually not the theme in force. `half` draws only the left
 * or the right half of the picture, for the System card, which shows Light beside Dark.
 */
const props = defineProps<{
  colors: ReadonlyMap<string, string>
  half?: 'left' | 'right' | undefined
}>()

const tone = (token: string): string | undefined => props.colors.get(token)
const fill = (token: string): { backgroundColor: string | undefined } => ({
  backgroundColor: tone(token),
})
const clip = (): { clipPath: string } | undefined =>
  props.half === undefined
    ? undefined
    : { clipPath: props.half === 'left' ? 'inset(0 50% 0 0)' : 'inset(0 0 0 50%)' }

/** The lengths of the bars standing for lines of text, as a share of the width. */
const TEXT_BARS = ['92%', '78%', '85%', '46%'] as const
const SIDEBAR_BARS = ['70%', '55%', '62%', '48%'] as const
</script>

<template>
  <div
    class="absolute inset-0 flex flex-col overflow-hidden"
    :style="{ ...fill('background'), ...clip() }"
    aria-hidden="true"
    data-theme-art
    :data-theme-art-half="half"
  >
    <div
      class="flex h-[9%] shrink-0 items-center gap-1 px-[3%]"
      :style="fill('titlebar')"
      data-art="titlebar"
    >
      <span
        class="h-[28%] w-[14%] rounded-full opacity-70"
        :style="fill('titlebar-foreground')"
      />
      <span class="flex-1" />
      <span
        v-for="at in 3"
        :key="at"
        class="size-[7%] min-h-[3px] min-w-[3px] rounded-[1px] opacity-70"
        :style="fill('titlebar-foreground')"
      />
    </div>
    <div class="flex min-h-0 flex-1">
      <div
        class="flex w-[28%] shrink-0 flex-col gap-[7%] border-r px-[3%] py-[4%]"
        :style="{ ...fill('sidebar'), borderRightColor: tone('sidebar-border') }"
        data-art="sidebar"
      >
        <div
          v-for="(width, at) in SIDEBAR_BARS"
          :key="at"
          class="flex h-[14%] items-center rounded-[1px] px-[8%]"
          :style="at === 1 ? fill('sidebar-accent') : undefined"
          :data-art="at === 1 ? 'sidebar-selected' : 'sidebar-row'"
        >
          <span
            class="h-[40%] rounded-full opacity-60"
            :style="{ ...fill('sidebar-foreground'), width }"
          />
        </div>
      </div>
      <div class="flex min-w-0 flex-1 flex-col">
        <div
          class="flex h-[14%] shrink-0 items-end gap-[3%] px-[3%] pt-[3%]"
          :style="fill('tabstrip')"
          data-art="tabstrip"
        >
          <span
            class="relative flex h-full w-[26%] items-center justify-center rounded-t-[2px]"
            :style="fill('tab-active')"
            data-art="tab-active"
          >
            <span
              class="mr-[22%] h-[22%] w-[42%] rounded-full opacity-80"
              :style="fill('tab-active-foreground')"
            />
            <!-- The dot the real tab shows for unsaved changes, in the color the theme gives it. -->
            <span
              class="absolute top-1/2 right-[14%] aspect-square h-[32%] min-h-[3px] -translate-y-1/2 rounded-full"
              :style="fill('primary')"
              data-art="tab-dirty"
            />
          </span>
          <span
            v-for="at in 2"
            :key="at"
            class="flex h-[88%] w-[22%] items-center justify-center"
          >
            <span
              class="h-[22%] w-[60%] rounded-full opacity-50"
              :style="fill('tab-foreground')"
            />
          </span>
        </div>
        <div
          class="flex min-h-0 flex-1 flex-col gap-[6%] overflow-hidden px-[6%] py-[5%]"
          data-art="pane"
        >
          <span
            class="block h-[8%] w-[48%] shrink-0 rounded-full"
            :style="fill('syntax-heading')"
            data-art="heading"
          />
          <div class="flex min-h-0 flex-1 flex-col gap-[7%]">
            <span
              v-for="(width, at) in TEXT_BARS"
              :key="at"
              class="block h-[7%] shrink-0 rounded-full opacity-55"
              :style="{ ...fill('foreground'), width }"
              data-art="text"
            />
          </div>
          <div
            class="flex h-[24%] shrink-0 flex-col justify-center gap-[12%] rounded-[2px] border px-[4%]"
            :style="{
              ...fill('syntax-code-background'),
              borderColor: tone('syntax-code-border'),
            }"
            data-art="code"
          >
            <span
              class="block h-[14%] w-[60%] rounded-full opacity-80"
              :style="fill('syntax-code')"
            />
            <span
              class="block h-[14%] w-[38%] rounded-full opacity-80"
              :style="fill('syntax-code')"
            />
          </div>
          <div class="flex shrink-0 items-center gap-[4%]">
            <span
              class="block size-[7%] min-h-1.5 min-w-1.5 rounded-full"
              :style="fill('primary')"
              data-art="accent"
            />
            <span
              class="block h-[28%] w-[30%] rounded-full"
              :style="fill('syntax-link')"
            />
          </div>
        </div>
      </div>
    </div>
    <div
      class="flex h-[8%] shrink-0 items-center gap-1 px-[3%]"
      :style="fill('statusbar')"
      data-art="statusbar"
    >
      <span
        class="h-[28%] w-[16%] rounded-full opacity-70"
        :style="fill('statusbar-foreground')"
      />
    </div>
  </div>
</template>
