import { activeDocument, describe, documentOfTab, followerOfTab } from '@/documents/store'
import { githubSlug, headingText, scanHeadings } from '@/editor/headingSlug'
import { linkTarget } from '@/editor/imagePaste'
import { recordInternalCopy } from '@/editor/rebasePaste'
import { rootOf } from '@/features/tree/store'
import { getHost } from '@/platform'
import { reportError, reportWarning } from '@/shell/toasts'
import { findPane } from '@/workbench/splitTree'
import { workbenchLayout } from '@/workbench/store'
import { relativePathOf } from '@/workbench/tabMenu'
import { sectionIndex } from './layout'

export interface ResolvedHeading {
  readonly line: number
  readonly level: number
  readonly text: string
  readonly slug: string
}

/** Formats a Markdown link to a heading (`[Text](#slug)` or `[Text](path#slug)`). */
export function formatHeadingLink(text: string, slug: string, relativePath?: string): string {
  const label = (text.trim() === '' ? slug : text.trim())
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
  if (relativePath === undefined || relativePath === '') return `[${label}](#${slug})`
  const target = linkTarget(relativePath.replaceAll('\\', '/'))
  if (target.startsWith('<') && target.endsWith('>')) {
    return `[${label}](<${target.slice(1, -1)}#${slug}>)`
  }
  return `[${label}](${target}#${slug})`
}

/** Every heading of the active Markdown tab with its rendered text and deduplicated GitHub slug. */
export function activeDocumentHeadings(): ResolvedHeading[] {
  const doc = activeDocument()
  if (doc?.kind !== 'markdown') return []
  const seen = new Map<string, number>()
  return scanHeadings(doc.master.doc).map((heading) => {
    const text = headingText(heading.text)
    const base = githubSlug(text)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return {
      line: heading.line,
      level: heading.level,
      text,
      slug: count === 0 ? base : `${base}-${String(count)}`,
    }
  })
}

/** The heading at `index` (when given) or the heading at/above the active tab's caret, or null. */
export function headingForCopy(index?: number): ResolvedHeading | null {
  const headings = activeDocumentHeadings()
  if (headings.length === 0) return null
  if (index !== undefined) return headings[index] ?? null
  const layout = workbenchLayout.value
  const tab = findPane(layout, layout.activePane)?.activeTab ?? null
  const follower = tab === null ? undefined : followerOfTab(tab)
  if (follower === undefined) return null
  const caretLine = follower.state.doc.lineAt(follower.state.selection.main.head).number
  const at = sectionIndex(headings, caretLine)
  return at >= 0 ? (headings[at] ?? null) : null
}

/** True when a heading link can be copied from the active tab (Markdown with a heading at/above caret). */
export function canCopyActiveHeadingLink(): boolean {
  return headingForCopy() !== null
}

/**
 * Copies a formatted link for a specific heading (used by the editor right-click context menu so
 * it targets the clicked heading even in Reading view where there is no caret).
 */
export async function copyHeadingLinkFor(
  tabId: string,
  text: string,
  slug: string,
  relative = false,
): Promise<boolean> {
  const doc = documentOfTab(tabId)
  let rel: string | undefined
  if (relative && doc !== undefined) {
    rel = doc.untitled ? doc.name : relativePathOf(doc.path)
  }
  const link = formatHeadingLink(text, slug, rel)
  try {
    const host = await getHost()
    await host.writeClipboard(link)
    if (relative && doc !== undefined && !doc.untitled) {
      const root = rootOf(doc.path)
      recordInternalCopy(root === undefined ? doc.path : `${root}/_`, link)
    }
    return true
  } catch (error) {
    reportError(`Could not copy heading link: ${describe(error)}`)
    return false
  }
}

/** Copies `[Heading](#slug)` or `[Heading](rel/path.md#slug)` to the system clipboard. */
export async function copyHeadingLink(
  options: { index?: number; relative?: boolean } = {},
): Promise<boolean> {
  const heading = headingForCopy(options.index)
  if (heading === null) {
    reportWarning('Place the caret under a Markdown heading to copy a link to it.')
    return false
  }
  const doc = activeDocument()
  let rel: string | undefined
  if (options.relative === true && doc !== undefined) {
    rel = doc.untitled ? doc.name : relativePathOf(doc.path)
  }
  const link = formatHeadingLink(heading.text, heading.slug, rel)
  try {
    const host = await getHost()
    await host.writeClipboard(link)
    if (options.relative === true && doc !== undefined && !doc.untitled) {
      const root = rootOf(doc.path)
      recordInternalCopy(root === undefined ? doc.path : `${root}/_`, link)
    }
    return true
  } catch (error) {
    reportError(`Could not copy heading link: ${describe(error)}`)
    return false
  }
}
