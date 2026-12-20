import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..', '..')
const DOCS = join(ROOT, 'docs')

const pages = [
  join(ROOT, 'README.md'),
  join(ROOT, 'CHANGELOG.md'),
  ...readdirSync(DOCS)
    .filter((name) => name.endsWith('.md'))
    .map((name) => join(DOCS, name)),
]

/** The text outside code blocks and inline code, where a bracket is not a link. */
const prose = (text: string) =>
  text.replace(/^ *```[\s\S]*?^ *```/gm, '').replace(/`[^`\n]*`/g, '``')

const targets = (text: string) =>
  [...prose(text).matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  )

/** The address GitHub gives a heading. */
const anchor = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s/g, '-')

const anchors = (text: string) =>
  [...text.replace(/^ *```[\s\S]*?^ *```/gm, '').matchAll(/^#+ +(.+?)\s*$/gm)].map((match) =>
    anchor(match[1] ?? ''),
  )

describe.each(pages.map((page) => [relative(ROOT, page).replaceAll('\\', '/'), page]))(
  '%s',
  (_, page) => {
    const text = readFileSync(page, 'utf8')

    it('links and pictures point at files and headings that exist', () => {
      const broken = targets(text)
        .filter((target) => !/^[a-z]+:/i.test(target))
        .filter((target) => {
          const [path = '', heading] = decodeURIComponent(target).split('#')
          const file = path === '' ? page : join(dirname(page), path)
          if (!existsSync(file)) return true
          return heading !== undefined && !anchors(readFileSync(file, 'utf8')).includes(heading)
        })
      expect(broken).toEqual([])
    })
  },
)

it('finds links, so an empty list of broken ones means something', () => {
  expect(targets(readFileSync(join(ROOT, 'README.md'), 'utf8')).length).toBeGreaterThan(10)
})
