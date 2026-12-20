<script setup lang="ts">
import { onScopeDispose, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import logo from '@/assets/icon.png'
import { openLicenses } from '@/features/licenses/state'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { describe } from '@/documents/store'
import { holdShortcuts } from '@/workbench/keyboard'
import { aboutOpen, aboutVersion, closeAbout, focusBeforeAbout } from './state'

/**
 * About Flitmark (ISC-1353, ISC-1393 to ISC-1395): the app icon in a column on the left; on the right
 * the name, the version, the license, "Powered by open-source software" (the last words open the
 * Licenses dialog on top of this one) and one text link to the project page. The link asks the host
 * to open its own fixed address, so this page names no address to open. A Close button sits at the
 * bottom right, and nothing in the dialog ever draws a focus ring (owner request); focus starts on the dialog.
 */
const LICENSE = 'MIT'
const PROJECT_LABEL = 'github.com/balazsbohonyi/flitmark'

/** A word that acts like a link: the accent color, underlined on hover, no button chrome. */
const LINK = 'cursor-default rounded-sm text-primary outline-none hover:underline'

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

/** Focus starts on the dialog itself, so no control shows a ring before a key was pressed. */
function startOnDialog(event: Event): void {
  event.preventDefault()
  if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true })
}

/** Focus goes back to where it was, which Reka cannot know when a palette row opened the dialog. */
function giveFocusBack(event: Event): void {
  const back = focusBeforeAbout()
  if (back === null) return
  event.preventDefault()
  back.focus({ preventScroll: true })
}

function openLicensesFrom(event: MouseEvent): void {
  openLicenses(event.currentTarget instanceof HTMLElement ? event.currentTarget : null)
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
      class="sm:max-w-md"
      :show-close-button="false"
      @open-auto-focus="startOnDialog"
      @close-auto-focus="giveFocusBack"
    >
      <div class="grid grid-cols-[auto_1fr] gap-5">
        <img
          :src="logo"
          alt=""
          data-about-logo
          class="size-20 rounded-2xl"
          draggable="false"
        />
        <div class="grid content-start gap-3">
          <DialogHeader>
            <DialogTitle>Flitmark</DialogTitle>
            <DialogDescription>A fast Markdown editor that edits inline.</DialogDescription>
          </DialogHeader>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[length:var(--text-compact)]">
            <dt class="text-muted-foreground">Version</dt>
            <dd data-about-version>{{ aboutVersion ?? '…' }}</dd>
            <dt class="text-muted-foreground">License</dt>
            <dd data-about-license>{{ LICENSE }}</dd>
          </dl>
          <p
            data-about-powered
            class="text-[length:var(--text-compact)]"
          >
            Powered by
            <button
              type="button"
              data-about-licenses
              :class="LINK"
              @click="openLicensesFrom"
            >
              open-source software
            </button>
          </p>
          <button
            type="button"
            data-about-link
            :class="[LINK, 'justify-self-start text-[length:var(--text-compact)]']"
            @click="openProject"
          >
            {{ PROJECT_LABEL }}
          </button>
        </div>
      </div>
      <DialogFooter>
        <DialogClose as-child>
          <Button
            variant="outline"
            class="focus-visible:border-border focus-visible:ring-0"
            data-about-close
          >
            Close
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
