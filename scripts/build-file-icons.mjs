#!/usr/bin/env node
/**
 * Packs the file-type icons of the sidebar, Ctrl+P and the tabs into one sprite, `public/file-icons.svg`.
 *
 *   node --disable-warning=ExperimentalWarning scripts/build-file-icons.mjs <path to the package>
 *
 * The folder is the unpacked `@pierre/trees` npm package (Apache-2.0), the icon set of T3 Code: get it
 * once with `npm pack @pierre/trees`, unpack it, and point this script at the `package/` folder. The
 * package is not a dependency. The ids come from `src/features/tree/fileIcons.ts`, so the sprite holds
 * exactly the icons that map can return. An id is a Pierre icon (`file-tree-builtin-<id>` in its
 * "complete" sheet) or a drawing of `scripts/file-icons-extra.svg`, which wins when both have the id.
 * Every icon becomes a `<symbol id="..." viewBox="...">` that keeps its own viewBox, and the ids
 * inside an icon (gradients, clip paths) get the icon's name as a prefix so two icons cannot collide.
 * The output is deterministic: the same input gives the same file.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { allFileIconIds } from '../src/features/tree/fileIcons.ts'

const dir = process.argv[2]
if (dir === undefined) {
  console.error('usage: build-file-icons.mjs <path to the unpacked @pierre/trees package>')
  process.exit(2)
}

const { getBuiltInSpriteSheet } = await import(
  pathToFileURL(join(resolve(dir), 'dist', 'builtInIcons.js')).href
)

/** Every `<symbol>` of a sheet by id. */
function symbolsOf(sheet, prefix) {
  const found = new Map()
  for (const match of sheet.matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/g)) {
    const id = /\bid="([^"]+)"/.exec(match[1] ?? '')?.[1]
    const viewBox = /\bviewBox="([^"]+)"/.exec(match[1] ?? '')?.[1]
    if (id === undefined || !id.startsWith(prefix) || viewBox === undefined) continue
    found.set(id.slice(prefix.length), { viewBox, inner: match[2] ?? '' })
  }
  return found
}

const pierre = symbolsOf(getBuiltInSpriteSheet('complete'), 'file-tree-builtin-')
const extra = symbolsOf(readFileSync(resolve('scripts/file-icons-extra.svg'), 'utf8'), '')

const symbols = []
for (const id of allFileIconIds()) {
  const found = extra.get(id) ?? pierre.get(id)
  if (found === undefined)
    throw new Error(`no icon "${id}" in the Pierre set or the extra drawings`)
  let inner = found.inner.trim()
  // Make the ids inside this icon its own: `id="a"` and every `url(#a)` or `href="#a"` that uses it.
  for (const match of inner.matchAll(/\bid="([^"]+)"/g)) {
    const old = match[1] ?? ''
    inner = inner.split(`"${old}"`).join(`"${id}-${old}"`)
    inner = inner.split(`#${old})`).join(`#${id}-${old})`)
    inner = inner.split(`"#${old}"`).join(`"#${id}-${old}"`)
  }
  // The Pierre classes (`bg`, `fg`) are for its own stylesheet, which the sprite does not carry.
  inner = inner.replace(/ class="[^"]*"/g, '')
  symbols.push(`<symbol id="${id}" viewBox="${found.viewBox}">${inner}</symbol>`)
}

const head = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">'
writeFileSync(resolve('public/file-icons.svg'), `${head}\n${symbols.join('\n')}\n</svg>\n`)
console.log(`wrote public/file-icons.svg with ${String(symbols.length)} icons`)
