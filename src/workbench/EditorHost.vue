<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { followLinkFrom } from '@/documents/links'
import { describe, followerOfTab } from '@/documents/store'
import type { EditorContextSnapshot } from '@/editor/contextMenu'
import { openRenameHeading } from '@/features/headingRename/store'
import { copyHeadingLinkFor } from '@/features/outline/copyLink'
import { rowsVersion, searchMarksShown } from '@/features/search/store'
import { syncSearchTicks } from '@/features/search/ticks'
import { settings } from '@/lib/settings'
import { getHost } from '@/platform'
import { reportError } from '@/shell/toasts'
import { runCommand, shortcutLabel } from './commands'
import { COMMAND_IDS } from './defaultCommands'
import { editorFocusRequest, isEditorFocusHeld } from './focus'
import { detectPlatform } from './keybinding'
import { followLink } from './linkedScroll'
import { PaneEditor } from './paneEditor'
import { selectTab, tabRecord } from './store'
import type { TabView } from './tabs'
import ParseProgress from './ParseProgress.vue'
import ViewSwitcher from './ViewSwitcher.vue'

const {
  tabId,
  active,
  view,
  rendered,
  switcherHidden = false,
  onEscape = undefined,
} = defineProps<{
  tabId: string
  active: boolean
  /** The tab's own view: live preview, raw Markdown or reading. */
  view: TabView
  /** The tab shows a file above the size limit and was asked to draw it rendered. */
  rendered: boolean
  /** Another pane is maximized, so this one is kept small: no floating view switcher. */
  switcherHidden?: boolean
  /** Called on Escape after higher-priority editor states and before folder-search marks. */
  onEscape?: () => boolean
}>()
const host = useTemplateRef<HTMLElement>('host')

// The editor is never reactive: editor objects stay out of Vue's reactivity. It stays for the life
// of the pane, and each tab's state is swapped in with `setState`, which keeps a tab switch cheap.
let editor: PaneEditor | undefined
/** How far the parse of a tab that is not drawn yet is, once the wait is long enough to say. */
const progress = ref<number | null>(null)
/** How far the minimap and the scrollbar reach in from the right edge, for the floating switcher. */
const room = ref(0)
/** The minimap's share of `room`, 0 when there is none. */
const minimap = ref(0)
/** Only a Markdown tab has a view to switch; where its switcher is, is `ui.markdownViewSwitcher`. */
const switchable = computed(() => tabRecord(tabId)?.kind === 'markdown')
/** Plain snapshot of what was right-clicked in this editor; no CM6 objects enter Vue state. */
const context = shallowRef<EditorContextSnapshot | null>(null)
/** Skips restoring focus to this editor when a chosen menu action intentionally focuses elsewhere. */
let skipFocusRestore = false

const platform = detectPlatform()
const shortcut = (id: string): string => shortcutLabel(id, platform) ?? ''

/** Whether the context-aware top section has any items to display above the Edit section. */
const hasContextItems = computed(() => {
  const ctx = context.value
  if (ctx === null) return false
  if (ctx.link !== null) return true
  if (ctx.heading !== null) return true
  return ctx.codeFence !== null
})

/** Whether the Format submenu is shown: editable Markdown tabs only. */
const showFormatSubmenu = computed(() => {
  const ctx = context.value
  return ctx !== null && ctx.isMarkdown && !ctx.isReading && !ctx.isReadOnly
})

const FORMAT_INLINE = [
  { id: COMMAND_IDS.bold, label: 'Bold' },
  { id: COMMAND_IDS.italic, label: 'Italic' },
  { id: COMMAND_IDS.inlineCode, label: 'Inline Code' },
  { id: COMMAND_IDS.strikethrough, label: 'Strikethrough' },
  { id: COMMAND_IDS.link, label: 'Insert Link' },
] as const

const FORMAT_BLOCKS = [
  { id: COMMAND_IDS.toggleTask, label: 'Toggle Task' },
  { id: COMMAND_IDS.toggleBulletList, label: 'Toggle Bullet List' },
  { id: COMMAND_IDS.toggleNumberedList, label: 'Toggle Numbered List' },
  { id: COMMAND_IDS.toggleBlockquote, label: 'Toggle Blockquote' },
] as const

/** Takes the tab off the link's scrolling when another one is shown here. */
let leaveScroll: (() => void) | undefined

function show(id: string): void {
  const follower = followerOfTab(id)
  if (follower === undefined || host.value === null) return
  editor ??= new PaneEditor(
    host.value,
    (percent) => {
      progress.value = percent
    },
    () => onEscape?.() ?? false,
  )
  editor.watchRoom((right, drawn) => {
    room.value = right
    minimap.value = drawn
  })
  // A tree click shows a file without taking focus away from the tree (ISC-255).
  editor.show(follower, active && !isEditorFocusHeld(), rendered, view)
  syncSearchTicks(id)
  // This tab's scrolling goes to its partner and back, while it is the one shown.
  leaveScroll?.()
  leaveScroll = followLink(id, editor)
}

onMounted(() => {
  show(tabId)
})
watch(
  () => [tabId, rendered] as const,
  ([id]) => {
    show(id)
  },
)
// The folder search's hits in the shown file are marked in it. They follow the list, and show only
// while the Search panel does.
watch([rowsVersion, searchMarksShown], () => {
  syncSearchTicks(tabId)
})
watch(
  () => active,
  (isActive) => {
    if (isActive && !isEditorFocusHeld()) editor?.focus()
  },
)
// Enter or a double click on a file in the tree asks for the caret, even when the tab did not change.
watch(editorFocusRequest, () => {
  if (active) editor?.focus()
})
watch(
  () => view,
  (next) => {
    editor?.setView(next)
  },
)

/** Captures the clicked target before Reka opens the themed context menu. */
function onContextMenu(event: MouseEvent): void {
  skipFocusRestore = false
  context.value =
    editor?.contextAt(event.clientX, event.clientY, event.target, switchable.value) ?? null
}

/** Restores focus cleanly to the editor when the context menu closes, unless an action moved focus. */
function onMenuCloseFocus(event: Event): void {
  event.preventDefault()
  const skip = skipFocusRestore
  skipFocusRestore = false
  if (skip) return
  if (context.value?.isReading === true) editor?.focusReading()
  else editor?.focus()
}

function runInEditor(action: () => unknown, movesFocus = false): void {
  if (movesFocus) skipFocusRestore = true
  selectTab(tabId)
  Promise.resolve(action()).catch((error: unknown) => {
    reportError(`Could not run editor action: ${describe(error)}`)
  })
}

function onFollowLink(split: boolean): void {
  const href = context.value?.link?.href
  if (href === undefined) return
  runInEditor(() => followLinkFrom(tabId, href, false, split ? { split: true } : undefined), true)
}

function onCopyLinkTarget(): void {
  const href = context.value?.link?.href
  if (href === undefined) return
  runInEditor(async () => {
    await (await getHost()).writeClipboard(href)
  })
}

function onCopyHeadingLink(relative: boolean): void {
  const heading = context.value?.heading
  if (heading === null || heading === undefined) return
  runInEditor(() => copyHeadingLinkFor(tabId, heading.text, heading.slug, relative))
}

function onRenameHeading(): void {
  const heading = context.value?.heading
  if (heading === null || heading === undefined) return
  runInEditor(async () => {
    editor?.placeCaretAt(heading.headerFrom)
    await openRenameHeading()
  }, true)
}

function onToggleFold(headerFrom: number): void {
  runInEditor(() => {
    editor?.toggleFoldAt(headerFrom)
  })
}

function onEditorCommand(id: string): void {
  runInEditor(() => {
    void runCommand(id)
  })
}

/**
 * Fallback for Escape when focus is inside the editor host (for example, on the scroller or a
 * rendered control in Reading view) where CodeMirror's `contentDOM` keymap did not receive the
 * key. Leaves events already handled by the editor alone.
 */
function onHostEscape(event: KeyboardEvent): void {
  if (event.defaultPrevented || onEscape === undefined) return
  if (!onEscape()) return
  event.preventDefault()
  event.stopPropagation()
  editor?.focus()
}

onBeforeUnmount(() => {
  leaveScroll?.()
  leaveScroll = undefined
  editor?.destroy()
  editor = undefined
})
</script>

<template>
  <div class="relative h-full min-h-0 w-full min-w-0">
    <ContextMenu>
      <ContextMenuTrigger as-child>
        <div
          ref="host"
          class="h-full min-h-0 w-full min-w-0"
          @contextmenu.capture="onContextMenu"
          @keydown.esc="onHostEscape"
        />
      </ContextMenuTrigger>
      <ContextMenuContent
        v-if="context !== null"
        class="min-w-56"
        data-editor-context-menu
        @close-auto-focus="onMenuCloseFocus"
      >
        <template v-if="context.link !== null">
          <ContextMenuItem
            data-editor-menu-item="follow-link"
            @select="onFollowLink(false)"
          >
            Follow Link
          </ContextMenuItem>
          <ContextMenuItem
            v-if="context.link.isLocal"
            data-editor-menu-item="open-link-split"
            @select="onFollowLink(true)"
          >
            Open Link in Split
          </ContextMenuItem>
          <ContextMenuItem
            data-editor-menu-item="copy-link-target"
            @select="onCopyLinkTarget"
          >
            Copy Link Target
          </ContextMenuItem>
        </template>

        <template v-if="context.heading !== null">
          <ContextMenuSeparator v-if="context.link !== null" />
          <ContextMenuItem
            data-editor-menu-item="copy-heading-link"
            @select="onCopyHeadingLink(false)"
          >
            Copy Link to Heading
          </ContextMenuItem>
          <ContextMenuItem
            data-editor-menu-item="copy-heading-relative-link"
            @select="onCopyHeadingLink(true)"
          >
            Copy Relative Link to Heading
          </ContextMenuItem>
          <ContextMenuItem
            v-if="!context.isReading && !context.isReadOnly"
            data-editor-menu-item="rename-heading"
            @select="onRenameHeading"
          >
            Rename Heading...
          </ContextMenuItem>
          <ContextMenuItem
            v-if="context.heading.foldable"
            data-editor-menu-item="toggle-heading-fold"
            @select="onToggleFold(context.heading.headerFrom)"
          >
            {{ context.heading.folded ? 'Unfold Section' : 'Fold Section' }}
          </ContextMenuItem>
        </template>

        <template v-else-if="context.codeFence !== null">
          <ContextMenuSeparator v-if="context.link !== null" />
          <ContextMenuItem
            data-editor-menu-item="toggle-code-fold"
            @select="onToggleFold(context.codeFence.headerFrom)"
          >
            {{ context.codeFence.folded ? 'Unfold Code Block' : 'Fold Code Block' }}
          </ContextMenuItem>
        </template>

        <ContextMenuSeparator v-if="hasContextItems" />

        <ContextMenuItem
          v-if="!context.isReading"
          :disabled="context.isReadOnly || !context.hasSelection"
          data-editor-menu-item="cut"
          @select="onEditorCommand(COMMAND_IDS.cut)"
        >
          Cut
          <ContextMenuShortcut>{{ shortcut(COMMAND_IDS.cut) }}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          :disabled="!context.hasSelection"
          data-editor-menu-item="copy"
          @select="onEditorCommand(COMMAND_IDS.copy)"
        >
          Copy
          <ContextMenuShortcut>{{ shortcut(COMMAND_IDS.copy) }}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="!context.isReading"
          :disabled="context.isReadOnly"
          data-editor-menu-item="paste"
          @select="onEditorCommand(COMMAND_IDS.paste)"
        >
          Paste
          <ContextMenuShortcut>{{ shortcut(COMMAND_IDS.paste) }}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="!context.isReading"
          :disabled="context.isReadOnly"
          data-editor-menu-item="paste-plain"
          @select="onEditorCommand(COMMAND_IDS.pastePlain)"
        >
          Paste as Plain Text
          <ContextMenuShortcut>{{ shortcut(COMMAND_IDS.pastePlain) }}</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem
          data-editor-menu-item="select-all"
          @select="onEditorCommand(COMMAND_IDS.selectAll)"
        >
          Select All
          <ContextMenuShortcut>{{ shortcut(COMMAND_IDS.selectAll) }}</ContextMenuShortcut>
        </ContextMenuItem>

        <template v-if="showFormatSubmenu">
          <ContextMenuSeparator />
          <ContextMenuSub>
            <ContextMenuSubTrigger data-editor-menu-item="format">Format</ContextMenuSubTrigger>
            <ContextMenuSubContent data-editor-format-submenu>
              <ContextMenuItem
                v-for="item in FORMAT_INLINE"
                :key="item.id"
                :data-editor-format-item="item.id"
                @select="onEditorCommand(item.id)"
              >
                {{ item.label }}
                <ContextMenuShortcut>{{ shortcut(item.id) }}</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                v-for="item in FORMAT_BLOCKS"
                :key="item.id"
                :data-editor-format-item="item.id"
                @select="onEditorCommand(item.id)"
              >
                {{ item.label }}
                <ContextMenuShortcut>{{ shortcut(item.id) }}</ContextMenuShortcut>
              </ContextMenuItem>
            </ContextMenuSubContent>
          </ContextMenuSub>
        </template>
      </ContextMenuContent>
    </ContextMenu>
    <ViewSwitcher
      v-if="switchable && !switcherHidden && settings.ui.markdownViewSwitcher === 'floating'"
      :tab-id="tabId"
      variant="floating"
      :right="room"
      :minimap="minimap"
    />
    <ParseProgress
      v-if="progress !== null"
      :percent="progress"
    />
  </div>
</template>
