/**
 * The outline: what the page asks for and what comes back, with the checks on it. Mirrors
 * `src-tauri/src/outline/mod.rs`.
 */
import { count, flag, record, text } from './checks'

/** What the page asks for: the text of a document with edits not yet saved, or the path of a file. */
export interface OutlineRequest {
  /** Names this scan, so a late answer can be told from the newest. */
  readonly id: number
  readonly text?: string
  readonly path?: string
}

/** A heading. */
export interface OutlineHeading {
  /** 1 to 6. */
  readonly level: number
  /** The line it starts on, from 1. */
  readonly line: number
  /** What it says, as written, without the `#` signs. */
  readonly text: string
}

/** What a scan found. */
export interface OutlineAnswer {
  readonly id: number
  readonly headings: readonly OutlineHeading[]
  /** There were more headings than Rust lists. */
  readonly truncated: boolean
}

/** The most headings one scan lists. Rust's `MAX_HEADINGS`. */
export const MAX_OUTLINE_HEADINGS = 50_000

/** One heading found across open workspace folders (`#` in Ctrl+P, issue #75). */
export interface WorkspaceHeadingItem {
  readonly path: string
  readonly rel: string
  readonly line: number
  readonly level: number
  readonly text: string
  readonly slug: string
  readonly matches: readonly number[]
}

/** What `workspace_headings_query` returns. */
export interface WorkspaceHeadingsAnswer {
  readonly items: readonly WorkspaceHeadingItem[]
  readonly total: number
  /** Some headings are left out: too many of them, or a file too large to be read. */
  readonly truncated: boolean
  /** Headings are still being read, so asking again finds more. */
  readonly reading: boolean
  /** Files whose headings were searched, of `files` there are. */
  readonly filesRead: number
  readonly files: number
}

/** Checks the answer of `workspace_headings_query`. */
export function parseWorkspaceHeadingsAnswer(value: unknown): WorkspaceHeadingsAnswer {
  const answer = record(value)
  const items = answer.items
  if (!Array.isArray(items)) throw new Error('items is not a list')
  return {
    total: count(answer, 'total', 0),
    truncated: flag(answer, 'truncated'),
    reading: flag(answer, 'reading'),
    filesRead: count(answer, 'filesRead', 0),
    files: count(answer, 'files', 0),
    items: (items as unknown[]).map((raw) => {
      const item = record(raw)
      const level = count(item, 'level', 1)
      if (level > 6) throw new Error('level is not a heading level')
      const matchesRaw = item.matches
      if (!Array.isArray(matchesRaw)) throw new Error('matches is not a list')
      return {
        path: text(item, 'path'),
        rel: text(item, 'rel'),
        line: count(item, 'line', 1),
        level,
        text: text(item, 'text'),
        slug: text(item, 'slug'),
        matches: (matchesRaw as unknown[]).map((at) => {
          if (typeof at !== 'number' || !Number.isInteger(at) || at < 0)
            throw new Error('match offset is not a count')
          return at
        }),
      }
    }),
  }
}

/** Checks the answer of `outline_scan`. */
export function parseOutlineAnswer(value: unknown): OutlineAnswer {
  const answer = record(value)
  const headings = answer.headings
  if (!Array.isArray(headings)) throw new Error('headings is not a list')
  return {
    id: count(answer, 'id', 0),
    truncated: flag(answer, 'truncated'),
    headings: (headings as unknown[]).map((item) => {
      const heading = record(item)
      const level = count(heading, 'level', 1)
      if (level > 6) throw new Error('level is not a heading level')
      return { level, line: count(heading, 'line', 1), text: text(heading, 'text') }
    }),
  }
}
