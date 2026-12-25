import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CALLOUT_TYPES } from '@/editor/livePreview/callout'
import {
  contrast,
  inGamut,
  luminance,
  parseColor,
  toHex,
  toOklchString,
  type Rgb,
} from '@/lib/color'
import { CONTRAST_PAIRS, OPTIONAL_TOKENS, THEME_TOKEN_NAMES } from '@/lib/themeTokens'

const root = resolve(import.meta.dirname, '../..')

function read(relative: string): string {
  return readFileSync(resolve(root, relative), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
}

/** Every `--name: value;` declaration in a stylesheet. */
function declarations(css: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    found.set(match[1] ?? '', (match[2] ?? '').trim())
  }
  return found
}

/** Every theme stylesheet in src/styles/themes, found by listing the folder: a new file is held to all of this. */
const themeFiles = readdirSync(resolve(root, 'src/styles/themes'))
  .filter((file) => file.endsWith('.css'))
  .sort()
const themes = new Map(
  themeFiles.map((file) => [file.replace(/\.css$/, ''), read(`src/styles/themes/${file}`)]),
)
const parsed = new Map([...themes].map(([name, css]) => [name, declarations(css)]))
const dark = parsed.get('dark') ?? new Map<string, string>()

/** `light` or `dark`, as the file says in its `color-scheme` line. */
const schemeOf = (name: string): string =>
  /color-scheme:\s*(light|dark)/.exec(themes.get(name) ?? '')?.[1] ?? ''

/** How much of its color the box of a callout has, in percent. */
const [lightTint = NaN, darkTint = NaN] = [
  ...read('src/styles/callouts.css').matchAll(/var\(--callout\) (\d+)%/g),
].map((match) => Number(match[1]))

const tokensCss = read('src/styles/tokens.css')

/** The `--color-x: var(--x)` lines of the `@theme inline` block: Tailwind utility to theme token. */
function colorMapping(): Map<string, string> {
  const block = /@theme inline\s*\{([\s\S]*?)\n\}/.exec(tokensCss)?.[1] ?? ''
  const mapping = new Map<string, string>()
  for (const [name, value] of declarations(block)) {
    const target = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
    if (name.startsWith('--color-') && target) mapping.set(name, target)
  }
  return mapping
}

function resolveToken(theme: Map<string, string>, name: string): string {
  let value = theme.get(name)
  for (let hops = 0; value !== undefined && hops < 5; hops++) {
    const next = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
    if (!next) return value
    value = theme.get(next)
  }
  throw new Error(`Cannot resolve ${name}`)
}

describe('theme files', () => {
  it('are the seven built-ins, and no other file sits in the folder', () => {
    expect([...themes.keys()]).toEqual([
      'dark',
      'fjord',
      'light',
      'monochrome',
      'moss',
      'onyx',
      'sepia',
    ])
  })

  it('define exactly the same tokens in every theme, and exactly the tokens the editor lists, less those a theme may leave out', () => {
    for (const [name, tokens] of parsed) {
      expect([name, [...tokens.keys()].sort()]).toEqual([
        name,
        [...THEME_TOKEN_NAMES]
          .filter((token) => !OPTIONAL_TOKENS.has(token))
          .map((token) => `--${token}`)
          .sort(),
      ])
    }
  })

  it('leave out Selection foreground, so selected text keeps its own colors (ISC-1575)', () => {
    expect(OPTIONAL_TOKENS.has('selection-foreground')).toBe(true)
    for (const [, tokens] of parsed) expect(tokens.has('--selection-foreground')).toBe(false)
  })

  it('give each theme its own color-scheme, and its own data-theme selector', () => {
    for (const [name, css] of themes) {
      expect(schemeOf(name)).toMatch(/^(light|dark)$/)
      expect(css).toContain(`[data-theme='${name}']`)
    }
    expect(schemeOf('dark')).toBe('dark')
    expect(schemeOf('light')).toBe('light')
    expect(schemeOf('sepia')).toBe('light')
    expect(schemeOf('monochrome')).toBe('dark')
    expect(schemeOf('onyx')).toBe('dark')
  })

  it('map every color token to a Tailwind utility, and every utility to a real token', () => {
    const mapped = colorMapping()
    const targets = [...mapped.values()].sort()
    expect(targets).toEqual([...dark.keys()].sort())
    for (const [name, target] of mapped) {
      expect(name).toBe(`--color-${target.slice(2)}`)
    }
  })

  it('keep every color out of tokens.css, so a theme file is the only place a color changes', () => {
    expect(tokensCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(tokensCss).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix)\(/i)
  })

  it('start the native window on the dark background, so launch has no color jump', () => {
    const config = JSON.parse(readFileSync(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8')) as {
      app: { windows: { backgroundColor?: string }[] }
    }
    expect(config.app.windows[0]?.backgroundColor?.toLowerCase()).toBe(
      dark.get('--background')?.toLowerCase(),
    )
  })

  it('start on the dark theme when the page has no theme class', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    expect(html).toMatch(/<html[^>]*class="dark"/)
    expect(html).toMatch(/<html[^>]*data-theme="dark"/)
  })
})

const PAIRS: [string, string, number][] = CONTRAST_PAIRS.map(([fg, bg, min]) => [
  `--${fg}`,
  `--${bg}`,
  min,
])

describe.each([...parsed])('%s theme colors', (name, theme) => {
  it('stay inside the sRGB gamut, so the browser shows the colors as written', () => {
    const outside: string[] = []
    for (const token of theme.keys()) {
      const value = resolveToken(theme, token)
      if (!/^(#|oklch\()/i.test(value)) continue
      if (!inGamut(parseColor(value))) outside.push(`${token}: ${value}`)
    }
    expect(outside).toEqual([])
  })

  it('keep the title and the text of a callout readable on its tinted box (ISC-1679)', () => {
    const mixed = (token: string): Rgb => {
      // The browser mixes in sRGB, so the channels are mixed as they are written.
      const [a, b] = [token, '--background'].map((name) =>
        toHex(parseColor(resolveToken(theme, name))),
      )
      const channel = (hex = '', at: number): number => Number.parseInt(hex.slice(at, at + 2), 16)
      const part = (schemeOf(name) === 'light' ? lightTint : darkTint) / 100
      return parseColor(
        `rgb(${[1, 3, 5].map((at) => String(Math.round(channel(a, at) * part + channel(b, at) * (1 - part)))).join(' ')})`,
      )
    }
    for (const type of CALLOUT_TYPES) {
      const box = mixed(`--callout-${type}`)
      for (const token of [`--callout-${type}`, '--foreground', '--syntax-link'])
        expect([type, token, contrast(parseColor(resolveToken(theme, token)), box)]).toEqual([
          type,
          token,
          expect.toSatisfy((ratio: number) => ratio >= 4.5),
        ])
    }
  })

  it('keep text readable on the surface it sits on', () => {
    const tooFaint: string[] = []
    for (const [foreground, background, minimum] of PAIRS) {
      const ratio = contrast(
        parseColor(resolveToken(theme, foreground)),
        parseColor(resolveToken(theme, background)),
      )
      if (ratio < minimum) {
        tooFaint.push(`${foreground} on ${background}: ${ratio.toFixed(2)}, needs ${minimum}`)
      }
    }
    expect(tooFaint).toEqual([])
  })

  it('tell the active tab from an idle one, and the sidebar from the editor', () => {
    const idle = parseColor(resolveToken(theme, '--tabstrip'))
    const active = parseColor(resolveToken(theme, '--tab-active'))
    const sidebar = parseColor(resolveToken(theme, '--sidebar'))
    const editor = parseColor(resolveToken(theme, '--background'))
    // In a light theme the strip is darker than the page, so the active tab has to stand out clearly.
    // Onyx's page is pure black and its strip may be at most 0.18 light (ISC-1189), which tops out
    // near 1.12, so its floor is lower (decisions.md, P9.3-T1).
    const floor = name === 'onyx' ? 1.1 : schemeOf(name) === 'light' ? 1.2 : 1.3
    expect(contrast(idle, active)).toBeGreaterThan(floor)
    expect(contrast(sidebar, editor)).toBeGreaterThan(1.03)
  })

  it('have no token for the idle tab: it shows the strip, and the pointer on it shows the accent (ISC-566)', () => {
    expect(theme.has('--tab-inactive')).toBe(false)
    const strip = parseColor(resolveToken(theme, '--tabstrip'))
    const hover = parseColor(resolveToken(theme, '--accent'))
    const text = parseColor(resolveToken(theme, '--accent-foreground'))
    // The hovered idle tab must show against the strip, and its text must still read on it.
    expect(contrast(hover, strip)).toBeGreaterThan(1.05)
    expect(contrast(text, hover)).toBeGreaterThanOrEqual(4.5)
  })

  it('set the strip apart from the content, and keep the separator visible on it (ISC-566)', () => {
    // Contrast against white falls as a color gets lighter.
    const white = parseColor('#ffffff')
    const against = (token: string): number =>
      contrast(parseColor(resolveToken(theme, token)), white)
    // A dark theme has a strip lighter than the content; a light one has it darker, so that the
    // active tab, which is the page color, stands out against it.
    if (schemeOf(name) === 'light') {
      expect(against('--tabstrip')).toBeGreaterThan(against('--background'))
      // And it is darker than the hover color too, so the pointer on an idle tab still shows.
      expect(against('--tabstrip')).toBeGreaterThan(against('--accent'))
    } else {
      expect(against('--tabstrip')).toBeLessThan(against('--background'))
    }
    const separator = parseColor(resolveToken(theme, '--tab-separator'))
    const strip = parseColor(resolveToken(theme, '--tabstrip'))
    expect(contrast(separator, strip)).toBeGreaterThan(1.2)
  })

  it('give the striped table rows a color of their own that shows and keeps the text readable (ISC-673)', () => {
    expect(theme.has('--table-stripe')).toBe(true)
    expect(colorMapping().get('--color-table-stripe')).toBe('--table-stripe')
    const stripe = parseColor(resolveToken(theme, '--table-stripe'))
    const page = parseColor(resolveToken(theme, '--background'))
    const text = parseColor(resolveToken(theme, '--foreground'))
    expect(contrast(text, stripe)).toBeGreaterThanOrEqual(4.5)
    // A tint of the page that is plainly there: the owner found the first one too faint (T29 round 2).
    expect(resolveToken(theme, '--table-stripe')).not.toBe(resolveToken(theme, '--background'))
    expect(contrast(stripe, page)).toBeGreaterThanOrEqual(1.08)
    // It is a quiet fill, not a block: it stays well short of the borders' own weight.
    expect(contrast(stripe, page)).toBeLessThan(1.25)
  })

  it('fill the open checkbox with a token of its own, tinted like the page (ISC-742)', () => {
    expect(theme.has('--checkbox-background')).toBe(true)
    expect(colorMapping().get('--color-checkbox-background')).toBe('--checkbox-background')
    const fill = parseColor(resolveToken(theme, '--checkbox-background'))
    // Near the page: a tint of it, not a block.
    expect(contrast(fill, parseColor(resolveToken(theme, '--background')))).toBeLessThan(1.35)
    // Sepia's page is cream, so a white box would stand out as it did before.
    if (name === 'sepia') expect(contrast(fill, parseColor('#ffffff'))).toBeGreaterThan(1.1)
    expect(CONTRAST_PAIRS).toContainEqual(['muted-foreground', 'checkbox-background', 3])
  })

  it('draw the code background apart from the page, and the code and heading text in the foreground (ISC-693, ISC-694, ISC-695)', () => {
    const page = parseColor(resolveToken(theme, '--background'))
    const codeBackground = parseColor(resolveToken(theme, '--syntax-code-background'))
    // Plainly there, as the table stripe is, and still a quiet fill.
    expect(contrast(codeBackground, page)).toBeGreaterThanOrEqual(1.08)
    expect(contrast(codeBackground, page)).toBeLessThan(1.25)
    // Neutral text: the same color as the body text.
    expect(resolveToken(theme, '--syntax-code')).toBe(resolveToken(theme, '--foreground'))
    expect(resolveToken(theme, '--syntax-heading')).toBe(resolveToken(theme, '--foreground'))
    // The pair stays: the code text must read on the code background.
    const text = parseColor(resolveToken(theme, '--syntax-code'))
    expect(contrast(text, codeBackground)).toBeGreaterThanOrEqual(4.5)
  })

  it('give code a border a little apart from its background: lighter in a dark theme, darker in a light one (ISC-710)', () => {
    expect(theme.has('--syntax-code-border')).toBe(true)
    const border = parseColor(resolveToken(theme, '--syntax-code-border'))
    const fill = parseColor(resolveToken(theme, '--syntax-code-background'))
    const black = parseColor('#000000')
    const ratio = contrast(border, fill)
    expect(ratio).toBeGreaterThanOrEqual(1.15)
    expect(ratio).toBeLessThan(1.6)
    // Against black, the lighter color has the larger contrast.
    const lighter = contrast(border, black) > contrast(fill, black)
    expect(lighter).toBe(schemeOf(name) === 'dark')
  })

  it('give the line numbers a strip and a color of their own, quiet and readable (ISC-630, ISC-631)', () => {
    expect(theme.has('--gutter')).toBe(true)
    expect(theme.has('--gutter-foreground')).toBe(true)
    // The utilities of both are mapped to them.
    expect(colorMapping().get('--color-gutter')).toBe('--gutter')
    expect(colorMapping().get('--color-gutter-foreground')).toBe('--gutter-foreground')
    const numbers = parseColor(resolveToken(theme, '--gutter-foreground'))
    const strip = parseColor(resolveToken(theme, '--gutter'))
    const page = parseColor(resolveToken(theme, '--background'))
    const text = parseColor(resolveToken(theme, '--foreground'))
    expect(contrast(numbers, strip)).toBeGreaterThanOrEqual(4.5)
    // Muted: not the color of the body text, and well under its contrast.
    expect(resolveToken(theme, '--gutter-foreground')).not.toBe(resolveToken(theme, '--foreground'))
    expect(contrast(numbers, strip)).toBeLessThan(contrast(text, page))
    // The strip has the page's own color: no box behind the numbers (owner, 2026-11-22). The token
    // stays, so a custom theme can still tint it.
    expect(resolveToken(theme, '--gutter')).toBe(resolveToken(theme, '--background'))
  })

  it('give the git names five colors of their own, readable on the sidebar and on its selected row (ISC-655)', () => {
    for (const token of [
      'git-added',
      'git-untracked',
      'git-conflicted',
      'git-modified',
      'git-ignored',
    ]) {
      expect(theme.has(`--${token}`), token).toBe(true)
      // The utility (`text-git-added` and the rest) is mapped to the token.
      expect(colorMapping().get(`--color-${token}`), token).toBe(`--${token}`)
      expect(THEME_TOKEN_NAMES.has(token), token).toBe(true)
    }
    const on = (token: string, surface: string): number =>
      contrast(parseColor(resolveToken(theme, token)), parseColor(resolveToken(theme, surface)))
    for (const surface of ['--sidebar', '--sidebar-accent']) {
      expect(on('--git-added', surface), `added on ${surface}`).toBeGreaterThanOrEqual(4.5)
      expect(on('--git-modified', surface), `modified on ${surface}`).toBeGreaterThanOrEqual(4.5)
      expect(on('--git-ignored', surface), `ignored on ${surface}`).toBeGreaterThanOrEqual(3)
      expect(on('--git-untracked', surface), `untracked on ${surface}`).toBeGreaterThanOrEqual(4.5)
      expect(on('--git-conflicted', surface), `conflicted on ${surface}`).toBeGreaterThanOrEqual(
        4.5,
      )
    }
    // Five different colors, and the ignored one is quieter than the body text of the sidebar.
    const values = [
      '--git-added',
      '--git-untracked',
      '--git-conflicted',
      '--git-modified',
      '--git-ignored',
    ].map((token) => resolveToken(theme, token))
    expect(new Set(values).size).toBe(5)
    expect(on('--git-ignored', '--sidebar')).toBeLessThan(on('--sidebar-foreground', '--sidebar'))
  })

  it('give a tooltip its own surface: lighter than the page in a dark theme, the popover color in a light one', () => {
    if (schemeOf(name) === 'light') {
      expect(resolveToken(theme, '--tooltip')).toBe(resolveToken(theme, '--popover'))
      return
    }
    const white = parseColor('#ffffff')
    const tooltip = parseColor(resolveToken(theme, '--tooltip'))
    const page = parseColor(resolveToken(theme, '--background'))
    expect(contrast(tooltip, page)).toBeGreaterThan(1.15)
    // Contrast against white falls as a color gets lighter.
    expect(contrast(tooltip, white)).toBeLessThan(contrast(page, white))
  })
})

describe.each([...parsed])('%s theme: the visible menu row (ISC-1381)', (name, theme) => {
  it('is set apart from the title bar and from the tab strip by its popover color', () => {
    const popover = parseColor(resolveToken(theme, '--popover'))
    for (const other of ['--titlebar', '--tabstrip']) {
      const ratio = contrast(popover, parseColor(resolveToken(theme, other)))
      // Onyx is the closest at 1.046; a theme with the same color in both places would be 1.
      expect(ratio, `${name}: --popover against ${other}`).toBeGreaterThanOrEqual(1.04)
    }
  })
})

describe('the Sepia theme (ISC-446)', () => {
  const sepia = parsed.get('sepia') ?? new Map<string, string>()
  const others = [parsed.get('dark'), parsed.get('light')]

  it('takes MarkdownWeave’s cream page and brown text', () => {
    expect(sepia.get('--background')?.toLowerCase()).toBe('#fdf6e3')
    expect(sepia.get('--foreground')?.toLowerCase()).toBe('#3b2f1e')
  })

  it('has a color of its own for every token it writes as a color, the warning and syntax colors included', () => {
    const copied: string[] = []
    for (const [token, value] of sepia) {
      if (value.startsWith('var(')) continue
      for (const other of others) if (other?.get(token) === value) copied.push(`${token}: ${value}`)
    }
    expect(copied).toEqual([])
    for (const token of ['--warning', '--syntax-keyword', '--syntax-string', '--syntax-comment']) {
      expect(sepia.get(token), token).toMatch(/^(#|oklch\()/)
    }
  })

  it('draws menus, dialogs and selects on a surface between the page and the sidebar, not white (ISC-1382)', () => {
    const lightness = (token: string): number => luminance(parseColor(resolveToken(sepia, token)))
    const popover = lightness('--popover')
    expect(popover).toBeLessThan(lightness('--background'))
    expect(popover).toBeGreaterThan(lightness('--sidebar'))
    // The old white-ish surface, `#fffaf0`, was lighter than the page itself.
    expect(popover).toBeLessThan(lightness('--card'))
    expect(
      contrast(
        parseColor(resolveToken(sepia, '--popover-foreground')),
        parseColor(resolveToken(sepia, '--popover')),
      ),
    ).toBeGreaterThanOrEqual(7)
  })
})

describe('the strip under a large file (ISC-892)', () => {
  it('is amber in every theme, faintly in Monochrome', () => {
    for (const [name, tokens] of parsed) {
      const value = resolveToken(tokens, '--warning-strip')
      const [, chroma, hue] = /^oklch\(\s*[\d.]+\s+([\d.]+)\s+([\d.]+)/.exec(value) ?? []
      expect(Number(hue), name).toBeGreaterThanOrEqual(55)
      expect(Number(hue), name).toBeLessThanOrEqual(95)
      expect(Number(chroma), name).toBeGreaterThanOrEqual(name === 'monochrome' ? 0.04 : 0.1)
    }
  })

  it('has its text held to the contrast floor', () => {
    expect(CONTRAST_PAIRS).toContainEqual(['warning-strip-foreground', 'warning-strip', 4.5])
  })
})

describe('Fjord and Moss, the two colorful dark built-ins (ISC-1282, ISC-1283)', () => {
  // The page may be written as hex, so every color goes through the same OKLCH reading.
  const oklchOf = (value: string | undefined): number[] =>
    [
      ...(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)/.exec(toOklchString(parseColor(value ?? '#000'))) ??
        []),
    ]
      .slice(1)
      .map(Number)
  const WANTED = [
    ['fjord', 230, 260],
    ['moss', 150, 170],
  ] as const

  it.each(WANTED)(
    'makes %s a dark theme with a deep page and a primary of its hue',
    (name, from, to) => {
      const theme = parsed.get(name) ?? new Map<string, string>()
      expect(schemeOf(name)).toBe('dark')
      const [pageLightness, pageChroma, pageHue] = oklchOf(theme.get('--background'))
      expect(pageLightness ?? 1).toBeLessThan(0.3)
      // A page you can tell from Dark's gray: it carries color.
      expect(pageChroma ?? 0).toBeGreaterThan(0.02)
      expect(pageHue ?? 0).toBeGreaterThanOrEqual(from)
      expect(pageHue ?? 0).toBeLessThanOrEqual(to)
      const [primaryLightness, primaryChroma, primaryHue] = oklchOf(theme.get('--primary'))
      expect(primaryLightness ?? 0).toBeGreaterThan(0.7)
      expect(primaryChroma ?? 0).toBeGreaterThan(0.08)
      expect(primaryHue ?? 0).toBeGreaterThanOrEqual(from - 20)
      expect(primaryHue ?? 0).toBeLessThanOrEqual(to + 20)
    },
  )

  it('imports both files in tokens.css, like the others', () => {
    for (const name of ['fjord', 'moss'])
      expect(tokensCss).toContain(`@import './themes/${name}.css';`)
  })
})

describe('the blue of Dark and Light is Onyx’s hue, a little lighter (ISC-1265, ISC-1278)', () => {
  const onyx = parsed.get('onyx') ?? new Map<string, string>()
  const light = parsed.get('light') ?? new Map<string, string>()
  const oklchOf = (value: string | undefined): number[] =>
    [...(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value ?? '') ?? [])].slice(1).map(Number)

  it('gives Dark Onyx’s hue and label, a lighter primary than Onyx and than after T17, and a drop mark that follows it (ISC-1278)', () => {
    expect(onyx.get('--primary')).toBe('oklch(0.68 0.17 255)')
    const [lightness, , hue] = oklchOf(dark.get('--primary'))
    // Lighter than the 0.68 of T17 and of Onyx, but still a blue the dark label reads on.
    expect(lightness).toBeGreaterThanOrEqual(0.72)
    expect(lightness).toBeLessThanOrEqual(0.76)
    expect(hue).toBe(255)
    const blue = parseColor(resolveToken(dark, '--primary'))
    const page = parseColor(resolveToken(dark, '--background'))
    const label = parseColor(resolveToken(dark, '--primary-foreground'))
    if (blue === null || page === null || label === null) throw new Error('unreadable colors')
    expect(inGamut(blue)).toBe(true)
    expect(contrast(label, blue)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(blue, page)).toBeGreaterThanOrEqual(4.5)
    expect(dark.get('--primary-foreground')).toBe(onyx.get('--primary-foreground'))
    expect(dark.get('--caret')).toBe(onyx.get('--caret'))
    // The drop mark is the primary at 22%, as Onyx's is its own.
    expect(dark.get('--drop-preview')).toBe(
      `${(dark.get('--primary') ?? '').replace(/\)$/, '')} / 22%)`,
    )
  })

  it('gives Light the hue and chroma of Onyx’s blue, lighter than after T17 and as light as the page lets it be (ISC-1278)', () => {
    const [lightness, chroma, hue] = oklchOf(light.get('--primary'))
    const [, onyxChroma, onyxHue] = oklchOf(onyx.get('--primary'))
    expect([chroma, hue]).toEqual([onyxChroma, onyxHue])
    // Onyx's own 0.68 is under 3:1 on the paper page; the lightness is what the contrast pairs allow.
    expect(lightness).toBeLessThan(0.68)
    expect(lightness).toBeGreaterThan(0.53)
    const page = parseColor(resolveToken(light, '--background'))
    const blue = parseColor(resolveToken(light, '--primary'))
    if (page === null || blue === null) throw new Error('unreadable colors')
    expect(contrast(blue, page)).toBeGreaterThanOrEqual(4.5)
    expect(inGamut(blue)).toBe(true)
    expect(light.get('--primary-foreground')).toMatch(/^oklch\(0\.985 /)
    // As light as 4.5:1 allows, to within 0.015: a slightly lighter blue is under it.
    const lighter = parseColor(
      `oklch(${String((lightness ?? 0) + 0.015)} ${String(chroma)} ${String(hue)})`,
    )
    if (lighter === null) throw new Error('unreadable color')
    expect(contrast(lighter, page)).toBeLessThan(4.5)
  })

  it('leaves no token at the old teal hues, 182 and 188, in the two files', () => {
    for (const name of ['dark', 'light']) {
      const teal = [...(parsed.get(name) ?? new Map<string, string>())].filter(([, value]) =>
        /oklch\([\d.]+ [\d.]+ (182|188)\b/.test(value),
      )
      expect(teal, name).toEqual([])
    }
  })
})

describe('the status bar has a line over it in the color of the split between panes (ISC-1266)', () => {
  it('is the handle token in every theme, a pixel wide', () => {
    for (const [name, theme] of parsed) expect(theme.get('--handle'), name).toBeDefined()
    const bar = readFileSync(resolve(root, 'src/shell/StatusBar.vue'), 'utf8')
    const footer = /<footer[\s\S]*?class="([^"]+)"/.exec(bar)?.[1] ?? ''
    expect(footer.split(/\s+/)).toEqual(expect.arrayContaining(['border-t', 'border-handle']))
    // The pane split draws its line with the same token.
    const split = readFileSync(resolve(root, 'src/workbench/SplitNodeView.vue'), 'utf8')
    expect(split).toMatch(/\bbg-handle\b/)
    // The miniature app of the Theme preview has the same line.
    const mini = readFileSync(resolve(root, 'src/features/themes/preview/MiniApp.vue'), 'utf8')
    expect(mini).toMatch(/h-statusbar[^"]*border-t border-handle/)
  })
})

describe('Markdown source link text and URL hues stay distinct (ISC-1422)', () => {
  const hueOf = (cssColor: string): number => {
    const [, hue] = /^oklch\([\d.]+ [\d.]+ ([\d.]+)/.exec(toOklchString(parseColor(cssColor))) ?? []
    if (hue === undefined) throw new Error(`missing OKLCH hue for ${cssColor}`)
    return Number(hue)
  }

  it('separates --source-link-text and --source-link-url by at least 90 OKLCH degrees in every chromatic built-in theme', () => {
    for (const [name, theme] of parsed) {
      if (name === 'monochrome') continue
      const textHue = hueOf(resolveToken(theme, '--source-link-text'))
      const urlHue = hueOf(resolveToken(theme, '--source-link-url'))
      const diff = Math.abs(textHue - urlHue)
      const separation = Math.min(diff, 360 - diff)
      expect(separation, `${name}: ${String(textHue)} vs ${String(urlHue)}`).toBeGreaterThanOrEqual(
        90,
      )
    }
    const sepia = parsed.get('sepia')
    expect(sepia?.get('--source-link-text')).toBe('var(--syntax-type)')
    expect(sepia?.get('--source-link-url')).toBe('var(--syntax-link)')
  })
})

describe('in-file find matches stay muted beside the active match (ISC-1424)', () => {
  it('gives --find-match a noticeably lower alpha than --find-match-active in every built-in theme while staying legible', () => {
    for (const [name, theme] of parsed) {
      const match = parseColor(resolveToken(theme, '--find-match'))
      const active = parseColor(resolveToken(theme, '--find-match-active'))
      const minGap = name === 'monochrome' ? 0.25 : 0.3
      expect(match.alpha, `${name} --find-match alpha`).toBeGreaterThanOrEqual(0.2)
      expect(match.alpha, `${name} --find-match alpha`).toBeLessThanOrEqual(0.5)
      expect(
        active.alpha - match.alpha,
        `${name}: ${String(active.alpha)} - ${String(match.alpha)}`,
      ).toBeGreaterThanOrEqual(minGap)
    }
  })
})
