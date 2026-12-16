<script setup lang="ts">
import { onScopeDispose, watch } from 'vue'
import { ExternalLinkIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { describe } from '@/documents/store'
import { holdShortcuts } from '@/workbench/keyboard'
import { aboutOpen, aboutVersion, closeAbout, focusBeforeAbout } from './state'

/**
 * About mdmate (ISC-1353): the name, the version, the license and one link to the project page.
 * The link asks the host to open its own fixed address, so this page names no address to open.
 */
const LICENSE = 'MIT'
const PROJECT_LABEL = 'github.com/balazsbohonyi/mdmate'

// No shortcut acts on the app behind the dialog while it is open.
let releaseShortcuts: (() => void) | undefined
watch(
  aboutOpen,
  (open) => {
    releaseShortcuts?.()
    releaseShortcuts = open ? holdShortcuts() : undefined
  },
  { immediate: true },
)
onScopeDispose(() => releaseShortcuts?.())

function onOpenChange(open: boolean): void {
  if (!open) closeAbout()
}

/** Focus goes back to where it was, which Reka cannot know when a palette row opened the dialog. */
function giveFocusBack(event: Event): void {
  const back = focusBeforeAbout()
  if (back === null) return
  event.preventDefault()
  back.focus({ preventScroll: true })
}

async function openProject(): Promise<void> {
  try {
    await (await getHost()).openProjectPage()
  } catch (error) {
    reportError(`Could not open the project page: ${describe(error)}`)
  }
}
</script>

<template>
  <Dialog
    :open="aboutOpen"
    @update:open="onOpenChange"
  >
    <DialogContent
      data-about-dialog
      class="sm:max-w-xs"
      @close-auto-focus="giveFocusBack"
    >
      <DialogHeader>
        <DialogTitle>mdmate</DialogTitle>
        <DialogDescription>A fast Markdown editor that edits inline.</DialogDescription>
      </DialogHeader>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[length:var(--text-compact)]">
        <dt class="text-muted-foreground">Version</dt>
        <dd data-about-version>{{ aboutVersion ?? '…' }}</dd>
        <dt class="text-muted-foreground">License</dt>
        <dd data-about-license>{{ LICENSE }}</dd>
      </dl>
      <Button
        variant="outline"
        size="sm"
        class="justify-self-start"
        data-about-link
        @click="openProject"
      >
        <ExternalLinkIcon data-icon="inline-start" />
        {{ PROJECT_LABEL }}
      </Button>
    </DialogContent>
  </Dialog>
</template>
