/**
 * A user theme file is data (ISC-448, ISC-449): what a value must look like to reach the page's
 * styles, what a file with bad parts costs, and how one color of a file is changed.
 */
import { describe, expect, it } from 'vitest'
import { BUILT_IN_THEMES } from '@/lib/builtinThemes'
import {
  checkThemeColor,
  editThemeColor,
  newThemeText,
  parseThemeText,
  type UserThemeData,
} from '@/lib/themeFile'
import { effectiveTokens } from '@/lib/themes'
import { REQUIRED_TOKEN_NAMES } from '@/lib/themeTokens'
import { parseJsonc } from '../helpers/jsonc'

describe('ISC-449: only a hex, rgb(), hsl() or oklch() color with plain numbers is a theme color', () => {
  it.each([
    '#fff',
    '#FFFF',
    '#12abEF',
    '#12abef80',
    'oklch(0.7 0.1 200)',
    'oklch(70% 0.1 200)',
    'oklch(0.7 0.1 200deg)',
    'oklch(0.7 0.1 200 / 0.5)',
    'oklch(0.7 0.1 200 / 50%)',
    'OKLCH(.7 .1 200)',
    '  #ffffff  ',
    'rgb(0, 128, 255)',
    'rgb(0,128,255)',
    'RGB(255, 255, 255)',
    'rgb(12.5, 0, 0)',
    'rgb(100%, 50%, 0%)',
    'rgba(0, 128, 255, 0.5)',
    'rgba(0, 128, 255, 50%)',
    'rgb(0, 128, 255, 0.5)',
    'rgb(0 128 255)',
    'rgb(0 128 255 / 0.5)',
    'rgb(0 128 255 / 50%)',
    'rgba(0 128 255 / 1)',
    'hsl(200, 50%, 40%)',
    'hsla(200, 50%, 40%, 0.5)',
    'hsl(200 50% 40%)',
    'hsl(200 50% 40% / 0.5)',
    'hsl(200deg 50% 40%)',
    'hsl(360, 100%, 100%)',
    'hsl(.5, 50%, 40%)',
    'HSLA(0, 0%, 0%, 0)',
  ])('takes %s', (value) => {
    expect(checkThemeColor(value).ok).toBe(true)
  })

  it.each([
    ['url(https://example.com/x)', 'a url'],
    ['var(--background)', 'a variable'],
    ['#ffffff; background: red', 'a second declaration'],
    ['#ffffff}', 'a closing brace'],
    ['#ffffff !important', 'important'],
    ['expression(alert(1))', 'an expression'],
    ['red', 'a named color'],
    ['hwb(200 20% 30%)', 'an hwb function'],
    ['lab(50% 20 30)', 'a lab function'],
    ['color(srgb 1 0 0)', 'the color function'],
    ['rgb(var(--x), 2, 3)', 'a variable inside rgb'],
    ['rgb(1, 2, var(--x))', 'a variable in the last channel'],
    ['rgb(calc(1) 2 3)', 'calc inside rgb'],
    ['rgb(none 2 3)', 'none inside rgb'],
    ['rgb(from red r g b)', 'a relative rgb'],
    ['rgb(1, 2, 3, 4, 5)', 'a fifth rgb argument'],
    ['rgb(1 2 3 / 0.5 / 0.5)', 'two alphas'],
    ['rgb(1, 2, 3', 'an unclosed rgb'],
    ['rgb()', 'an empty rgb'],
    ['rgb(1, 2)', 'two rgb channels'],
    ['rgb(256, 0, 0)', 'a channel above 255'],
    ['rgb(-1, 0, 0)', 'a negative channel'],
    ['rgb(+1, 0, 0)', 'a signed channel'],
    ['rgb(1e2, 0, 0)', 'an exponent'],
    ['rgb(0x10, 0, 0)', 'a hex channel'],
    ['rgb(101%, 0%, 0%)', 'a percentage above 100'],
    ['rgb(1, 2%, 3)', 'channels mixing numbers and percentages'],
    ['rgb(1 2, 3)', 'mixed separators'],
    ['rgb(1, 2 3)', 'mixed separators the other way'],
    ['rgb(1, 2, 3 / 0.5)', 'a slash in the comma form'],
    ['rgb(1 2 3, 0.5)', 'a comma alpha in the space form'],
    ['rgb(1 2 3 0.5)', 'a fourth value with no slash'],
    ['rgb(1, 2, 3,)', 'a trailing comma'],
    ['rgb(1, 2, 3) extra', 'text after rgb'],
    ['rgb(1, 2, 3);', 'a semicolon after rgb'],
    ['rgb(1, 2, 3) !important', 'important after rgb'],
    ['rgba(1, 2, 3, 2)', 'an alpha above 1'],
    ['rgba(1, 2, 3, -0.1)', 'a negative alpha'],
    ['rgba(1, 2, 3, 101%)', 'an alpha percentage above 100'],
    ['rgb(1.2.3, 2, 3)', 'a number with two dots'],
    [`rgb(1, 2, 3${' '.repeat(10_000)})`, 'a long gap in rgb'],
    [`rgb(${'1'.repeat(10_000)}, 2, 3)`, 'a 10 KB channel'],
    ['hsl(var(--h), 50%, 50%)', 'a variable inside hsl'],
    ['hsl(200, 50%, var(--l))', 'a variable in the lightness'],
    ['hsl(calc(200), 50%, 50%)', 'calc inside hsl'],
    ['hsl(from red h s l)', 'a relative hsl'],
    ['hsl(361, 50%, 50%)', 'a hue above 360'],
    ['hsl(-10, 50%, 50%)', 'a negative hue'],
    ['hsl(200, 101%, 50%)', 'a saturation above 100'],
    ['hsl(200, 50%, 101%)', 'a lightness above 100'],
    ['hsl(200, 50, 50)', 'a saturation and lightness without a percent sign'],
    ['hsl(200 50 50)', 'the space form without percent signs'],
    ['hsl(200, 50%)', 'two hsl values'],
    ['hsl(200, 50%, 50%, 0.5, 1)', 'a fifth hsl argument'],
    ['hsl(200 50% 50% / 2)', 'an hsl alpha above 1'],
    ['hsl(200, 50%; 50%)', 'a semicolon inside hsl'],
    ['hsl(200grad 50% 50%)', 'a hue in grads'],
    ['hsl(200rad 50% 50%)', 'a hue in radians'],
    ['hsl(200turn 50% 50%)', 'a hue in turns'],
    ['hsl(200, 50%, 50%) !important', 'important after hsl'],
    ['hsl(200, 50%, 50%)}', 'a brace after hsl'],
    [`hsl(200, 50%, 50%${' '.repeat(10_000)})`, 'a long gap in hsl'],
    ['color-mix(in srgb, red, blue)', 'color-mix'],
    ['oklch(0.7 0.1', 'an unclosed oklch'],
    ['oklch(0.7 0.1 200) extra', 'text after the color'],
    ['oklch(2 0.1 200)', 'lightness above 1'],
    ['oklch(0.7 0.9 200)', 'chroma above 0.5'],
    ['oklch(0.7 0.1 400)', 'hue above 360'],
    ['oklch(0.7 0.1 200 / 2)', 'alpha above 1'],
    ['oklch(0.7 -0.1 200)', 'a negative number'],
    ['oklch(var(--x) 0.1 200)', 'a variable inside oklch'],
    ['#12', 'two hex digits'],
    ['#12345', 'five hex digits'],
    ['#1234567', 'seven hex digits'],
    ['#ggg', 'a bad hex digit'],
    ['', 'nothing'],
    ['   ', 'only spaces'],
    [`#${'a'.repeat(10_000)}`, 'a 10 KB string'],
    [`oklch(0.7 0.1 200${' '.repeat(10_000)})`, 'a long gap'],
  ])('refuses %s (%s)', (value) => {
    expect(checkThemeColor(value).ok).toBe(false)
  })

  it.each([42, null, undefined, true, ['#fff'], { a: 1 }])(
    'refuses %j, which is not text',
    (value) => {
      expect(checkThemeColor(value).ok).toBe(false)
    },
  )

  it.each([
    'rgb(1, 2, 3, 4, 5)',
    'rgb(var(--x), 1, 2)',
    'rgb(1 2, 3)',
    'hsl(10, 20, 30)',
    'rgb(256, 0, 0)',
    'hsl(361, 50%, 50%)',
  ])('says what an rgb or hsl color is, and not only that a number is off, for %s', (value) => {
    const verdict = checkThemeColor(value)
    expect(verdict.ok).toBe(false)
    expect(verdict.ok ? '' : verdict.why).toContain('plain numbers in range')
    expect(verdict.ok ? '' : verdict.why).not.toContain('out of range:')
  })

  it('hands back the trimmed text it checked', () => {
    expect(checkThemeColor('  #ABCDEF ')).toEqual({ ok: true, value: '#ABCDEF' })
  })
})

describe('ISC-448: a theme file is read as data', () => {
  const parse = (text: string): UserThemeData => {
    const parsed = parseThemeText(text)
    if (!parsed.ok) throw new Error(parsed.message)
    return parsed.theme
  }

  it('takes the name, the base and every good color of a known token', () => {
    const theme = parse(
      '{ "name": "Night owl", "base": "sepia", "colors": { "background": "#101418", "foreground": "oklch(0.9 0.02 90)" } }',
    )
    expect(theme.name).toBe('Night owl')
    expect(theme.base).toBe('sepia')
    expect([...theme.colors]).toEqual([
      ['background', '#101418'],
      ['foreground', 'oklch(0.9 0.02 90)'],
    ])
    expect(theme.problems).toEqual([])
  })

  it('has Dark for a base when there is none, and no name', () => {
    const theme = parse('{ "colors": {} }')
    expect(theme.base).toBe('dark')
    expect(theme.name).toBeNull()
  })

  it('reads comments and trailing commas, as settings.json does', () => {
    const theme = parse(
      '// mine\n{ "base": "light", /* x */ "colors": { "primary": "#112233", }, }',
    )
    expect(theme.base).toBe('light')
    expect(theme.colors.get('primary')).toBe('#112233')
  })

  it('drops a bad value and says which token, keeping the good ones', () => {
    const theme = parse(
      '{ "colors": { "background": "url(x)", "foreground": "#ffffff", "primary": "red" } }',
    )
    expect([...theme.colors.keys()]).toEqual(['foreground'])
    expect(theme.problems).toHaveLength(2)
    expect(theme.problems[0]).toContain('colors.background')
    expect(theme.problems[1]).toContain('colors.primary')
  })

  it('ignores a key and a token it does not know, saying nothing about them', () => {
    const theme = parse(
      '{ "future": 1, "colors": { "not-a-token": "#ffffff", "__proto__": "#fff", "constructor": "#fff", "background": "#000000" } }',
    )
    expect([...theme.colors.keys()]).toEqual(['background'])
    expect(theme.problems).toEqual([])
  })

  it('falls back to Dark for a base it does not know, and says so', () => {
    const theme = parse('{ "base": "neon" }')
    expect(theme.base).toBe('dark')
    expect(theme.problems[0]).toContain('base')
  })

  it('refuses a name that is not a short text, but keeps the rest', () => {
    const theme = parse(
      `{ "name": ${JSON.stringify('x'.repeat(61))}, "colors": { "primary": "#112233" } }`,
    )
    expect(theme.name).toBeNull()
    expect(theme.problems[0]).toContain('name')
    expect(theme.colors.get('primary')).toBe('#112233')
  })

  it('takes "colors" that is not an object as no colors, with a notice', () => {
    const theme = parse('{ "colors": ["#fff"] }')
    expect(theme.colors.size).toBe(0)
    expect(theme.problems[0]).toContain('colors')
  })

  it('refuses a file that is not JSON, naming the line', () => {
    const parsed = parseThemeText('{\n  "colors": {\n    "background": #fff\n  }\n}')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.message).toContain('JSON')
      expect(parsed.spot.line).toBe(3)
    }
  })

  it.each(['[]', '"text"', '12', 'null', ''])('refuses %j, which is not one object', (text) => {
    expect(parseThemeText(text).ok).toBe(false)
  })

  it('reads a file that starts with a byte-order mark', () => {
    expect(parseThemeText('﻿{ "base": "light" }').ok).toBe(true)
  })

  it('runs nothing in a file: a function-looking value is only text that fails the check', () => {
    const theme = parse('{ "colors": { "background": "(() => { throw new Error() })()" } }')
    expect(theme.colors.size).toBe(0)
  })
})

describe('a new theme file', () => {
  const dark = effectiveTokens({ palette: 'dark', overrides: new Map() })

  it('holds the base and a color for every token, and reads back as the same theme', () => {
    const text = newThemeText('Dark copy', 'dark', dark)
    const parsed = parseThemeText(text)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.theme.name).toBe('Dark copy')
    expect(parsed.theme.base).toBe('dark')
    expect(parsed.theme.problems).toEqual([])
    expect([...parsed.theme.colors.keys()].sort()).toEqual([...REQUIRED_TOKEN_NAMES].sort())
    expect(parsed.theme.colors.size).toBe(REQUIRED_TOKEN_NAMES.size)
  })

  it('writes literal colors only, never a reference to another token', () => {
    for (const id of ['dark', 'light', 'sepia'] as const) {
      const text = newThemeText(id, id, effectiveTokens({ palette: id, overrides: new Map() }))
      expect(text).not.toContain('var(')
      const colors = (parseJsonc(text) as { colors: Record<string, string> }).colors
      for (const value of Object.values(colors)) expect(checkThemeColor(value).ok).toBe(true)
    }
  })

  it('carries the comments that say what the file is, and a heading for each group', () => {
    const text = newThemeText(
      'x',
      'light',
      effectiveTokens({ palette: 'light', overrides: new Map() }),
    )
    expect(text).toContain('// A Flitmark theme.')
    for (const heading of ['Core', 'Sidebar', 'Chrome', 'Editor', 'Syntax'])
      expect(text).toContain(`// ${heading}`)
  })

  it('quotes a name that needs it', () => {
    const text = newThemeText('A "quoted" \\ name', 'dark', dark)
    expect((parseJsonc(text) as { name: string }).name).toBe('A "quoted" \\ name')
  })

  it('resolves every built-in token to a color the file check accepts', () => {
    for (const theme of Object.values(BUILT_IN_THEMES)) {
      expect(theme.tokens.size).toBe(REQUIRED_TOKEN_NAMES.size)
      for (const [token, value] of effectiveTokens({ palette: theme.id, overrides: new Map() })) {
        expect(checkThemeColor(value).ok, `${theme.id} ${token}: ${value}`).toBe(true)
      }
    }
  })
})

describe('ISC-454: changing one color of a file', () => {
  const FILE = `{
  // my theme
  "name": "Mine",
  "base": "dark",
  "future": { "keep": [1, 2] },
  "colors": {
    // the page
    "background": "#101418",
    "foreground": "#eeeeee"
  }
}
`

  it('changes only that value and leaves the comments, the unknown key and the layout', () => {
    const edited = editThemeColor(FILE, 'background', '#202428')
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.text).toBe(FILE.replace('#101418', '#202428'))
  })

  it('adds a token the file does not hold, inside "colors"', () => {
    const edited = editThemeColor(FILE, 'primary', '#336699')
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    const parsed = parseJsonc(edited.text) as { colors: Record<string, string>; future: unknown }
    expect(parsed.colors).toEqual({
      background: '#101418',
      foreground: '#eeeeee',
      primary: '#336699',
    })
    expect(parsed.future).toEqual({ keep: [1, 2] })
    expect(edited.text).toContain('// my theme')
    expect(edited.text).toContain('// the page')
  })

  it('makes "colors" when the file has none', () => {
    const edited = editThemeColor('{ "base": "light" }', 'primary', '#336699')
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(parseJsonc(edited.text)).toEqual({ base: 'light', colors: { primary: '#336699' } })
  })

  it('keeps Windows line endings', () => {
    const crlf = FILE.replace(/\n/g, '\r\n')
    const edited = editThemeColor(crlf, 'primary', '#336699')
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.text).not.toMatch(/(?<!\r)\n/)
  })

  it('refuses a file that is not valid JSON and a value that is not a color', () => {
    const broken = editThemeColor('{ "colors": { "background": #fff } }', 'primary', '#336699')
    expect(broken.ok).toBe(false)
    if (!broken.ok) expect(broken.message).toContain('not valid JSON')
    expect(editThemeColor(FILE, 'primary', 'red').ok).toBe(false)
    expect(editThemeColor(FILE, 'primary', 'url(x)').ok).toBe(false)
  })

  it('refuses a token that is not one of the theme', () => {
    expect(editThemeColor(FILE, 'not-a-token', '#336699').ok).toBe(false)
    expect(editThemeColor(FILE, '__proto__', '#336699').ok).toBe(false)
  })

  it('names the file in a refusal when it is given', () => {
    const broken = editThemeColor('nope', 'primary', '#336699', 'mine.json')
    expect(broken.ok).toBe(false)
    if (!broken.ok) expect(broken.message).toContain('mine.json')
  })
})
