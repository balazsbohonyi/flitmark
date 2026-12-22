// ISC-1188: Onyx is a built-in theme like the other four: listed, found by its id in any case, a
// complete token set, and accepted by the `theme` setting.
import { describe, expect, it } from 'vitest'
import { BUILT_IN_IDS, BUILT_IN_THEMES, builtInFor } from '@/lib/builtinThemes'
import { SETTING_DEFS } from '@/lib/settingsFile'
import { checkThemeLabel } from '@/lib/themeNames'
import { REQUIRED_TOKEN_NAMES } from '@/lib/themeTokens'

describe('the built-in themes (ISC-1188)', () => {
  it('list Onyx and Monochrome before Sepia, then Fjord and Moss (ISC-1282)', () => {
    expect([...BUILT_IN_IDS]).toEqual([
      'dark',
      'light',
      'onyx',
      'monochrome',
      'sepia',
      'fjord',
      'moss',
    ])
    for (const [id, label] of [
      ['fjord', 'Fjord'],
      ['moss', 'Moss'],
    ] as const) {
      expect(BUILT_IN_THEMES[id].label).toBe(label)
      expect(BUILT_IN_THEMES[id].scheme).toBe('dark')
    }
    expect(BUILT_IN_THEMES.onyx.label).toBe('Onyx')
    expect(BUILT_IN_THEMES.onyx.scheme).toBe('dark')
  })

  it('find Onyx by its id in any case', () => {
    expect(builtInFor('onyx')?.id).toBe('onyx')
    expect(builtInFor(' ONYX ')?.id).toBe('onyx')
  })

  it('give every built-in exactly the tokens the editor lists, less those a theme may leave out', () => {
    for (const id of BUILT_IN_IDS) {
      expect([id, [...BUILT_IN_THEMES[id].tokens.keys()].sort()]).toEqual([
        id,
        [...REQUIRED_TOKEN_NAMES].sort(),
      ])
    }
  })

  it('keep a user theme from taking the name Onyx', () => {
    expect(checkThemeLabel('Onyx', []).ok).toBe(false)
    expect(checkThemeLabel('onyx', []).ok).toBe(false)
  })

  it('are accepted by the theme setting', () => {
    expect(SETTING_DEFS.theme.check('onyx').ok).toBe(true)
  })
})
