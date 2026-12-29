import { describe, expect, it } from 'vitest'
import { Text } from '@codemirror/state'
import { githubSlug, headingAnchors, headingText } from '@/editor/headingSlug'

/**
 * Exact same parity table tested in Rust (`src-tauri/src/outline/slug.rs`), pinning ISC-1741.
 */
const PARITY_CASES: readonly (readonly [
  raw: string,
  expectedText: string,
  expectedSlug: string,
])[] = [
  ['Hello World', 'Hello World', 'hello-world'],
  ['**Bold** and *Italic*', 'Bold and Italic', 'bold-and-italic'],
  ['Use `foo_bar` here', 'Use foo_bar here', 'use-foo_bar-here'],
  ['Read [the docs](https://example.com "title")', 'Read the docs', 'read-the-docs'],
  ['See [Ref][id] now', 'See Ref now', 'see-ref-now'],
  ['With ![badge](img.png) icon', 'With  icon', 'with--icon'],
  ['HTML <span>Inner</span> & <kbd>Ctrl</kbd>', 'HTML Inner & Ctrl', 'html-inner--ctrl'],
  ['Autolink <https://example.com>', 'Autolink https://example.com', 'autolink-httpsexamplecom'],
  ['Escaped \\*star\\* and \\[br\\]', 'Escaped *star* and [br]', 'escaped-star-and-br'],
  ['Strike ~~old~~ new', 'Strike old new', 'strike-old-new'],
  ['snake_case_name stays', 'snake_case_name stays', 'snake_case_name-stays'],
  ['Café & Résumé — 2026!', 'Café & Résumé — 2026!', 'café--résumé--2026'],
  ['日本語の見出し', '日本語の見出し', '日本語の見出し'],
  ['`a **b**` stays literal', 'a **b** stays literal', 'a-b-stays-literal'],
]

describe('ISC-1741: headingSlug parity with Rust outline::slug', () => {
  it.each(PARITY_CASES)('matches Rust heading_text and github_slug for %s', (raw, text, slug) => {
    const rendered = headingText(raw)
    expect(rendered).toBe(text)
    expect(githubSlug(rendered)).toBe(slug)
  })

  it('numbers duplicate headings identically to Rust', () => {
    const doc = Text.of(['# Intro', '## Setup', '## Setup', '### **Setup**'])
    expect(headingAnchors(doc).map((a) => a.slug)).toEqual(['intro', 'setup', 'setup-1', 'setup-2'])
  })
})
