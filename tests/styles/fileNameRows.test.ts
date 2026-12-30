import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * ISC-1844: a file name wider than its list ends in an ellipsis, and only once the folder beside it
 * has no room left. jsdom lays nothing out, so this reads the classes that do it: the name may
 * shrink, and the folder takes what is left without asking for any.
 */
const NAMES: Record<string, readonly string[]> = {
  'src/features/references/ReferencesPanel.vue': ['group.name', 'nameOf(row.path)', 'nameOf(row)'],
  'src/features/search/SearchPanel.vue': ['baseName(row.path)'],
}

describe('file names in the lists of the sidebar', () => {
  for (const [file, names] of Object.entries(NAMES))
    for (const name of names)
      it(`${name} in ${file} is cut with an ellipsis, after its folder`, () => {
        const source = readFileSync(join(process.cwd(), file), 'utf8')
        const [before = '', after = ''] = source.split(`{{ ${name} }}`)
        const classesOf = (text: string): string[] => text.split(' ')
        const own = classesOf(/<span class="([^"]*)">$/.exec(before)?.[1] ?? '')
        const folder = classesOf(/<span class="([^"]*)"/.exec(after)?.[1] ?? '')
        expect(own).toEqual(expect.arrayContaining(['min-w-0', 'truncate']))
        expect(own).not.toContain('shrink-0')
        expect(folder).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'truncate']))
      })
})
