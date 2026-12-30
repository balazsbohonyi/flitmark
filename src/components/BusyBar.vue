<script setup lang="ts">
/**
 * The moving line under a panel's heading while its answer is worked out and nothing says how much
 * is left. The parent is `relative`. With `late` it shows only once the wait is long enough to
 * notice, so an answer that comes at once does not make it flash.
 */
defineProps<{ readonly label: string; readonly late?: boolean }>()
</script>

<template>
  <div
    role="progressbar"
    :aria-label="label"
    class="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden"
    :class="late ? 'busy-late' : ''"
  >
    <div class="busy-bar h-full w-1/3 bg-primary" />
  </div>
</template>

<style scoped>
.busy-bar {
  animation: busy 1.1s ease-in-out infinite;
}
.busy-late {
  animation: busy-appear 0s 200ms both;
}
@keyframes busy {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}
@keyframes busy-appear {
  from {
    visibility: hidden;
  }
  to {
    visibility: visible;
  }
}
/* No motion asked for: a still bar says the same thing. */
@media (prefers-reduced-motion: reduce) {
  .busy-bar {
    animation: none;
    width: 100%;
    opacity: 0.5;
  }
}
</style>
