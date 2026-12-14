// @vitest-environment jsdom
/**
 * File-type icons in the sidebar (ISC-576, ISC-577, ISC-1321, ISC-1323, ISC-1324): the name-to-icon map,
 * the local sprite it points into, its hues, and the rows that carry the icon. The look on screen is
 * checked in a browser.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nextTick, type App } from 'vue'
import { tooltipApp } from '../helpers/tooltips'
import { resetDocuments } from '@/documents/store'
import {
  allFileIconIds,
  DEFAULT_FILE_ICON,
  FILE_ICON_HUES,
  fileIconFor,
  fileIconHue,
  FOLDER_ICON,
} from '@/features/tree/fileIcons'
import FileTree from '@/features/tree/FileTree.vue'
import { resetTree, restoreWorkspace, toggleFolder } from '@/features/tree/store'
import { setHost } from '@/platform'
import { createMockHost } from '@/platform/mock'
import { resetSidebar } from '@/workbench/sidebar'
import { resetWorkbench } from '@/workbench/store'

describe('the icon a file name gets (ISC-576)', () => {
  it('maps common extensions to their icon', () => {
    const cases: [string, string][] = [
      ['notes.md', 'markdown'],
      ['a.txt', 'text'],
      ['data.json', 'json'],
      ['ci.yml', 'yml'],
      ['ci.yaml', 'yml'],
      ['Cargo.toml', 'rust'],
      ['main.rs', 'rust'],
      ['app.ts', 'typescript'],
      ['app.js', 'javascript'],
      ['App.vue', 'vue'],
      ['index.html', 'html'],
      ['site.css', 'css'],
      ['run.sh', 'bash'],
      ['logo.png', 'image'],
      ['photo.JPG', 'image'],
      ['logo.svg', 'svg'],
      ['paper.pdf', 'pdf'],
      ['backup.zip', 'zip'],
      ['x.py', 'python'],
    ]
    for (const [name, icon] of cases) expect([name, fileIconFor(name)]).toEqual([name, icon])
  })

  it('is case-insensitive', () => {
    expect(fileIconFor('README.MD')).toBe(fileIconFor('readme.md'))
    expect(fileIconFor('Notes.MD')).toBe('markdown')
    expect(fileIconFor('PACKAGE.JSON')).toBe('npm')
    expect(fileIconFor('DOCKERFILE')).toBe('docker')
  })

  it('reads the longest known extension of a double extension', () => {
    expect(fileIconFor('types.d.ts')).toBe('typescript')
    expect(fileIconFor('a.test.d.ts')).toBe('typescript')
    expect(fileIconFor('a.test.ts')).toBe('typescript-test')
    expect(fileIconFor('bundle.tar.gz')).toBe('zip')
    expect(fileIconFor('x.config.json')).toBe('json')
    expect(fileIconFor('a.b.c.md')).toBe('markdown')
  })

  it('lets a file name beat its extension', () => {
    expect(fileIconFor('package.json')).toBe('npm')
    expect(fileIconFor('tsconfig.json')).toBe('typescript')
    expect(fileIconFor('pnpm-lock.yaml')).toBe('pnpm')
    expect(fileIconFor('vite.config.ts')).toBe('vite')
    expect(fileIconFor('AGENTS.md')).toBe('agents')
    expect(fileIconFor('CLAUDE.md')).toBe('claude')
    expect(fileIconFor('Cargo.lock')).toBe('rust')
    expect(fileIconFor('.gitignore')).toBe('git')
    expect(fileIconFor('LICENSE')).toBe('text')
    // The same extension without the special name keeps the type icon.
    expect(fileIconFor('other.json')).toBe('json')
    expect(fileIconFor('notes.md')).toBe('markdown')
  })

  it('treats a leading dot as part of the name, and knows the .env family', () => {
    expect(fileIconFor('.env')).toBe('text')
    expect(fileIconFor('.env.local')).toBe('text')
    expect(fileIconFor('.env.production')).toBe('text')
    expect(fileIconFor('.hidden')).toBe(DEFAULT_FILE_ICON)
    expect(fileIconFor('.hidden.json')).toBe('json')
  })

  it('gives a file it does not know the default icon', () => {
    for (const name of ['unknown.xyz', 'README', 'noextension', 'a.', '.', '', 'archive.']) {
      expect([name, fileIconFor(name)]).toEqual([name, DEFAULT_FILE_ICON])
    }
  })

  it('knows no name that only the prototype of an object knows', () => {
    for (const name of ['a.constructor', 'a.toString', 'constructor', 'a.__proto__', '__proto__']) {
      expect([name, fileIconFor(name)]).toEqual([name, DEFAULT_FILE_ICON])
    }
  })

  it('draws the types that have no Pierre icon with the drawings of T3 Code', () => {
    const cases: [string, string][] = [
      ['paper.pdf', 'pdf'],
      ['letter.docx', 'word'],
      ['sheet.xlsx', 'spreadsheet'],
      ['data.csv', 'spreadsheet'],
      ['deck.pptx', 'slides'],
      ['clip.mp4', 'video'],
      ['fix.patch', 'diff'],
      ['feed.xml', 'xml'],
      ['Cargo.toml', 'rust'],
      ['rules.toml', 'toml'],
      ['run.ps1', 'powershell'],
    ]
    for (const [name, icon] of cases) expect([name, fileIconFor(name)]).toEqual([name, icon])
  })

  it('returns only ids the map lists', () => {
    const ids = new Set(allFileIconIds())
    for (const name of [
      'a.md',
      'b.ts',
      'c.d.ts',
      'package.json',
      '.env',
      'x.unknown',
      'Dockerfile',
    ]) {
      expect(ids.has(fileIconFor(name))).toBe(true)
    }
    expect(ids.has(DEFAULT_FILE_ICON)).toBe(true)
    expect(ids.has(FOLDER_ICON)).toBe(true)
  })
})

describe('the hue of an icon (ISC-1321)', () => {
  it('gives a type the color of its language, and a type with none gray', () => {
    expect(fileIconHue('typescript')).toBe('blue')
    expect(fileIconHue('markdown')).toBe('green')
    expect(fileIconHue('json')).toBe('orange')
    expect(fileIconHue('javascript')).toBe('yellow')
    expect(fileIconHue(DEFAULT_FILE_ICON)).toBe('gray')
    expect(fileIconHue('no-such-icon')).toBe('gray')
  })

  it('only uses hues the list names', () => {
    for (const id of allFileIconIds()) expect(FILE_ICON_HUES).toContain(fileIconHue(id))
  })
})

describe('the sprite the icons come from (ISC-577)', () => {
  const sprite = readFileSync('public/file-icons.svg', 'utf8')
  const symbolIds = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((match) => match[1] ?? '')

  it('has one symbol for every icon the map can return, and no others', () => {
    expect([...symbolIds].sort()).toEqual(allFileIconIds())
    expect(new Set(symbolIds).size).toBe(symbolIds.length)
  })

  it('gives each symbol a viewBox, so it scales to the 16 px slot', () => {
    expect(sprite.match(/<symbol id="[^"]+" viewBox="[-\d. ]+">/g)?.length).toBe(symbolIds.length)
  })

  it('paints with currentColor only, so the hue comes from the stylesheet (ISC-1321)', () => {
    const paints = [...sprite.matchAll(/\b(fill|stroke|stop-color)="([^"]*)"/g)].map(
      (match) => match[2] ?? '',
    )
    expect(paints.length).toBeGreaterThan(0)
    const odd = paints.filter(
      (paint) =>
        !['currentColor', 'currentcolor', 'none'].includes(paint) && !paint.startsWith('url(#'),
    )
    expect(odd).toEqual([])
    expect(sprite).not.toMatch(/#[0-9a-f]{3,8}\b(?![^<]*>[^<]*<\/)/i)
    expect(sprite).not.toMatch(/\bstyle="/)
  })

  it('paints no background box: no symbol has an unfilled path that covers its view box (ISC-662)', () => {
    // An SVG path with no fill is black, so a bare `M0 0h24v24H0z` is a black square behind the icon.
    const symbols = [...sprite.matchAll(/<symbol id="([^"]+)" viewBox="([^"]+)">(.*?)<\/symbol>/gs)]
    const boxes = symbols
      .filter(([, , viewBox = '', inner = '']) => {
        const width = Number(viewBox.split(' ')[2])
        return [...inner.matchAll(/<path([^>]*)>/g)].some(([, attributes = '']) => {
          if (attributes.includes('fill=')) return false
          const box = /d="M0 0h(\d+(?:\.\d+)?)v(\d+(?:\.\d+)?)H0z"/i.exec(attributes)
          return box !== null && Number(box[1]) >= width
        })
      })
      .map(([, id]) => id)
    expect(symbols.length).toBe(symbolIds.length)
    expect(boxes).toEqual([])
  })

  it('holds nothing that loads from the network or runs: no links, scripts, images or handlers', () => {
    expect(sprite).not.toMatch(/https?:\/\/(?!www\.w3\.org\/)/)
    expect(sprite).not.toMatch(/<script|<image|<foreignObject|<style|\bon\w+=/i)
    expect(sprite).not.toMatch(/href="(?!#)/)
  })

  it('keeps the ids inside an icon apart, so two icons cannot take each other a gradient', () => {
    const inner = [...sprite.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1] ?? '')
    const inside = inner.filter((id) => !symbolIds.includes(id))
    expect(new Set(inner).size).toBe(inner.length)
    for (const id of inside) {
      expect(symbolIds.some((symbol) => id.startsWith(`${symbol}-`))).toBe(true)
    }
    // Every reference points at an id that exists.
    for (const match of sprite.matchAll(/url\(#([^)]+)\)/g)) expect(inner).toContain(match[1])
  })

  it('ships the licence of the icons beside the sprite', () => {
    const licence = readFileSync('public/file-icons-LICENSE.txt', 'utf8')
    for (const word of [
      'Apache License, Version 2.0',
      'Pierre',
      'MIT License',
      'T3 Code',
      'ISC License',
      'Lucide',
      'CC0',
      'Simple Icons',
    ]) {
      expect(licence).toContain(word)
    }
  })
})

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
async function flush(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await settle()
    await nextTick()
  }
}

describe('a file row in the tree (ISC-576)', () => {
  let mounted: { app: App; root: HTMLElement } | undefined

  beforeEach(async () => {
    resetTree()
    resetDocuments()
    resetWorkbench()
    resetSidebar()
    setHost(
      createMockHost({
        files: {
          '/work/a.md': '# a\n',
          '/work/data.json': '{}\n',
          '/work/lib.rs': 'fn main() {}\n',
          '/work/mystery.xyz': 'x\n',
          '/work/sub/b.ts': 'export {}\n',
        },
        roots: ['/work'],
      }),
    )
    await restoreWorkspace(['/work'])
    await flush()
    const root = document.createElement('div')
    document.body.append(root)
    const app = tooltipApp(FileTree)
    app.mount(root)
    mounted = { app, root }
    await flush()
  })

  afterEach(() => {
    mounted?.app.unmount()
    mounted?.root.remove()
    mounted = undefined
    document.body.replaceChildren()
    setHost(undefined)
    resetTree()
  })

  const rowIcon = (name: string): string | null | undefined =>
    document.body
      .querySelector(`[data-row-path="/work/${name}"] [data-file-icon]`)
      ?.getAttribute('data-file-icon')

  it('carries the icon of its file type, and the unknown type the default', () => {
    expect(rowIcon('a.md')).toBe('markdown')
    expect(rowIcon('data.json')).toBe('json')
    expect(rowIcon('lib.rs')).toBe('rust')
    expect(rowIcon('mystery.xyz')).toBe(DEFAULT_FILE_ICON)
  })

  it('points the icon at the local sprite', () => {
    const use = document.body.querySelector('[data-row-path="/work/a.md"] svg use')
    expect(use?.getAttribute('href')).toMatch(/^\/?file-icons\.svg#markdown$/)
  })

  it('gives the icon the hue of its type', () => {
    const hue = (name: string): string | null | undefined =>
      document.body
        .querySelector(`[data-row-path="/work/${name}"] [data-file-icon]`)
        ?.getAttribute('data-file-hue')
    expect(hue('a.md')).toBe('green')
    expect(hue('lib.rs')).toBe('orange')
    expect(hue('mystery.xyz')).toBe('gray')
  })

  it('has only the chevron on a folder row, closed or open: no file icon and no folder icon (ISC-1323)', async () => {
    const folder = (): Element | null => document.body.querySelector('[data-row-path="/work/sub"]')
    expect(folder()).not.toBeNull()
    for (const open of [false, true]) {
      if (open) {
        await toggleFolder('/work/sub', '/work')
        await flush()
      }
      expect(folder()?.querySelector('[data-file-icon]')).toBeNull()
      expect(folder()?.querySelector('[data-folder-icon]')).toBeNull()
      expect(folder()?.querySelectorAll('svg')).toHaveLength(1)
      expect(folder()?.querySelector('svg')?.getAttribute('class')).toMatch(/lucide-chevron-/)
    }
  })

  it('puts the icon of a file in the column of the chevron, so a file name and a folder name line up', () => {
    const lead = (path: string): Element | null | undefined =>
      document.body.querySelector(`[data-row-path="${path}"]`)?.firstElementChild
    expect(lead('/work/a.md')?.getAttribute('data-file-icon')).toBe('markdown')
    expect(lead('/work/sub')?.getAttribute('class')).toContain('size-4')
    expect(lead('/work/a.md')?.getAttribute('class')).toContain('size-4')
  })
})
