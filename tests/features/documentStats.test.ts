// @vitest-environment jsdom
// ISC-1782, ISC-1783: document statistics computation and status bar stats popover.
import { Text } from '@codemirror/state'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { openPath, resetDocuments } from '@/documents/store'
import { computeDocumentStats, formatReadingTime } from '@/editor/textStats'
import { activeDocumentStats, STATUS_COUNT_DELAY_MS } from '@/features/status/fileStatus'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import StatusBar from '@/shell/StatusBar.vue'
import { clearCommands } from '@/workbench/commands'
import { registerDefaultCommands } from '@/workbench/defaultCommands'
import { editorFocusRequest } from '@/workbench/focus'
import { resetWorkbench } from '@/workbench/store'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

describe('computeDocumentStats and formatReadingTime (ISC-1782)', () => {
  it('handles an empty document cleanly', () => {
    const stats = computeDocumentStats(Text.of(['']))
    expect(stats).toEqual({
      words: 0,
      chars: 0,
      charsNoSpaces: 0,
      readingMinutes: 0,
      paragraphs: 0,
      headings: 0,
      tasks: { done: 0, total: 0 },
    })
    expect(formatReadingTime(0)).toBe('0 min read')
  })

  it('formats reading time at 200 words per minute', () => {
    expect(formatReadingTime(0)).toBe('0 min read')
    expect(formatReadingTime(1)).toBe('< 1 min read')
    expect(formatReadingTime(199)).toBe('< 1 min read')
    expect(formatReadingTime(200)).toBe('1 min read')
    expect(formatReadingTime(201)).toBe('2 min read')
    expect(formatReadingTime(750)).toBe('4 min read')
  })

  it('counts words, chars, non-space chars, paragraphs, headings, and tasks while skipping frontmatter and code fences', () => {
    const doc = Text.of([
      '---',
      'title: Spec',
      '---',
      '# Overview',
      '',
      'First paragraph line one',
      'and line two with emoji \u{1F600}.',
      '',
      'Setext Heading',
      '--------------',
      '',
      'Second paragraph.',
      '',
      '```md',
      '# Not a heading',
      '- [x] Not a task',
      '```',
      '',
      '- [x] Done item',
      '- [X] Also done',
      '- [ ] Pending item',
      '',
      '---',
      '',
      '> Quoted paragraph.',
    ])
    const stats = computeDocumentStats(doc)
    expect(stats.headings).toBe(2) // # Overview and Setext Heading
    expect(stats.paragraphs).toBe(3) // First paragraph, Second paragraph, Quoted paragraph
    expect(stats.tasks).toEqual({ done: 2, total: 3 })
    // Emoji counts as 1 char, not 2 UTF-16 code units.
    expect(stats.chars).toBe(doc.length - 1)
    expect(stats.charsNoSpaces).toBeLessThan(stats.chars)
    expect(stats.words).toBeGreaterThan(20)
    expect(stats.readingMinutes).toBe(1)
  })
})

describe('status bar document stats popover (ISC-1783)', () => {
  const FILES: Record<string, string> = {
    '/work/with-tasks.md': [
      '# Roadmap',
      '',
      'First paragraph with five words.',
      '',
      'Second paragraph.',
      '',
      '- [x] Ship folding',
      '- [ ] Ship context menu',
    ].join('\n'),
    '/work/no-tasks.md': '# Plain Note\n\nJust one short paragraph.\n',
    '/work/main.rs': 'fn main() {}\n',
  }

  let mounted: { app: App; root: HTMLElement } | undefined

  beforeEach(async () => {
    resetDocuments()
    resetWorkbench()
    setHost(createMockHost({ files: FILES, roots: ['/work'] }))
    clearCommands()
    registerDefaultCommands()
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp(StatusBar)
    app.mount(root)
    mounted = { app, root }
    await nextTick()
  })

  afterEach(() => {
    mounted?.app.unmount()
    mounted?.root.remove()
    mounted = undefined
    resetDocuments()
    resetWorkbench()
    setHost(undefined)
    document.body.replaceChildren()
  })

  const settle = async (): Promise<void> => {
    await sleep(STATUS_COUNT_DELAY_MS + 80)
    await nextTick()
  }

  it('opens on word-count click, renders all stats including tasks, and restores editor focus on Escape', async () => {
    await openPath('/work/with-tasks.md')
    await settle()

    const focusBefore = editorFocusRequest.value

    const button = document.querySelector<HTMLButtonElement>('[data-status-item="words"]')
    expect(button).not.toBeNull()
    expect(button!.tagName).toBe('BUTTON')
    expect(document.querySelector('[data-stats-popover]')).toBeNull()

    button!.click()
    await nextTick()

    const popover = document.querySelector<HTMLElement>('[data-stats-popover]')
    expect(popover).not.toBeNull()
    const expected = activeDocumentStats()!
    expect(popover!.querySelector('[data-stat="words"]')?.textContent.trim()).toBe(
      expected.words.toLocaleString('en-US'),
    )
    expect(popover!.querySelector('[data-stat="chars"]')?.textContent.trim()).toBe(
      expected.chars.toLocaleString('en-US'),
    )
    expect(popover!.querySelector('[data-stat="chars-no-spaces"]')?.textContent.trim()).toBe(
      expected.charsNoSpaces.toLocaleString('en-US'),
    )
    expect(popover!.querySelector('[data-stat="reading-time"]')?.textContent.trim()).toBe(
      '< 1 min read',
    )
    expect(popover!.querySelector('[data-stat="paragraphs"]')?.textContent.trim()).toBe('2')
    expect(popover!.querySelector('[data-stat="headings"]')?.textContent.trim()).toBe('1')
    expect(popover!.querySelector('[data-stat="tasks"]')?.textContent.trim()).toBe('1 / 2')

    popover!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    await sleep(30)
    expect(document.querySelector('[data-stats-popover]')).toBeNull()
    expect(editorFocusRequest.value).toBeGreaterThan(focusBefore)
  })

  it('hides the Tasks row when the document has no task items', async () => {
    await openPath('/work/no-tasks.md')
    await settle()

    const button = document.querySelector<HTMLButtonElement>('[data-status-item="words"]')!
    button.click()
    await nextTick()

    const popover = document.querySelector<HTMLElement>('[data-stats-popover]')
    expect(popover).not.toBeNull()
    expect(popover!.querySelector('[data-stat="headings"]')?.textContent.trim()).toBe('1')
    expect(popover!.querySelector('[data-stat="paragraphs"]')?.textContent.trim()).toBe('1')
    expect(popover!.querySelector('[data-stat="tasks"]')).toBeNull()
  })

  it('returns null from activeDocumentStats for non-Markdown tabs', async () => {
    await openPath('/work/main.rs')
    await settle()
    expect(activeDocumentStats()).toBeNull()
    expect(document.querySelector('[data-status-item="words"]')).toBeNull()
  })
})
