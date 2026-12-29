import { Text } from '@codemirror/state'
import { githubSlug, headingText, scanHeadings } from '@/editor/headingSlug'
import { rankByFuzzy } from '@/lib/fuzzy'
import {
  MAX_OUTLINE_HEADINGS,
  type OutlineAnswer,
  type WorkspaceHeadingItem,
  type WorkspaceHeadingsAnswer,
} from './outline'

/**
 * The browser mock's outline: the editor's own heading scan, which the parity table
 * (`tests/fixtures/outline-parity.json`) holds to the same answers as Rust's. It lets the panel run
 * in a browser and in the page's own tests; the scan that matters for a big file is Rust's.
 */
export function mockOutline(id: number, text: string): OutlineAnswer {
  const found = scanHeadings(Text.of(text.split(/\r\n?|\n/)))
  const truncated = found.length > MAX_OUTLINE_HEADINGS
  return {
    id,
    truncated,
    headings: found
      .slice(0, MAX_OUTLINE_HEADINGS)
      .map((heading) => ({ level: heading.level, line: heading.line, text: heading.text })),
  }
}

/** Browser mock for `workspace_headings_query` across open roots, over the files read so far. */
export function mockWorkspaceHeadings(
  listed: readonly { readonly path: string; readonly rel: string; readonly text: string }[],
  unread: number,
  query: string,
  limit: number,
): WorkspaceHeadingsAnswer {
  const files = listed.slice(0, Math.max(0, listed.length - unread))
  const progress = {
    truncated: false,
    reading: unread > 0,
    filesRead: files.length,
    files: listed.length,
  }
  const all: Omit<WorkspaceHeadingItem, 'matches'>[] = []
  for (const file of files) {
    const doc = Text.of(file.text.split(/\r\n?|\n/))
    const seen = new Map<string, number>()
    for (const heading of scanHeadings(doc)) {
      const rendered = headingText(heading.text)
      const base = githubSlug(rendered)
      const count = seen.get(base) ?? 0
      seen.set(base, count + 1)
      if (rendered === '') continue
      all.push({
        path: file.path,
        rel: file.rel,
        line: heading.line,
        level: heading.level,
        text: rendered,
        slug: count === 0 ? base : `${base}-${String(count)}`,
      })
    }
  }
  const trimmed = query.trim()
  if (trimmed === '') {
    const sorted = [...all].sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line)
    return {
      items: sorted.slice(0, limit).map((item) => ({ ...item, matches: [] })),
      total: sorted.length,
      ...progress,
    }
  }
  const ranked = rankByFuzzy(all, trimmed, (item) => item.text)
  return {
    items: ranked.slice(0, limit).map(({ item, hit }) => ({ ...item, matches: hit.matches })),
    total: ranked.length,
    ...progress,
  }
}
