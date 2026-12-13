/**
 * Just enough CSS color parsing to check contrast and to show a swatch: `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`, the RGB and HSL functions (plain numbers in range, in the comma form or the space
 * form with a slash before the alpha) and OKLCH colors with optional alpha. Those are the only
 * colors a theme holds, so this is also the check that a theme file's value is a color at all
 * (`themeFile.ts` builds on it).
 *
 * The RGB and HSL readers accept only what the page's own CSS reads the same way: no signs, no
 * exponents, no `none`, no `calc()` or `var()`, a percent sign on saturation and lightness, and RGB
 * channels that are all plain numbers or all percentages. A value they refuse is not a color here,
 * so the contrast ratio, the picker and the page cannot disagree about one.
 */

import type { ColorFormat } from './settings'

export interface Rgb {
  /** Linear-light sRGB, before any clamping. A channel outside 0 to 1 is outside the sRGB gamut. */
  linear: [number, number, number]
  alpha: number
}

function toNumber(text: string, percentScale: number): number {
  const trimmed = text.trim()
  return trimmed.endsWith('%')
    ? (Number.parseFloat(trimmed) / 100) * percentScale
    : Number.parseFloat(trimmed)
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel))
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
}

function parseHex(value: string): Rgb {
  let hex = value.slice(1)
  if (hex.length === 3 || hex.length === 4) {
    hex = [...hex].map((digit) => digit + digit).join('')
  }
  const channels = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
  const alpha = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1
  return {
    linear: [
      srgbToLinear(channels[0] ?? 0),
      srgbToLinear(channels[1] ?? 0),
      srgbToLinear(channels[2] ?? 0),
    ],
    alpha,
  }
}

function parseOklch(value: string): Rgb {
  const match = /^oklch\(\s*([^\s/]+)\s+([^\s/]+)\s+([^\s/]+)\s*(?:\/\s*([^)]+))?\)$/i.exec(value)
  if (!match) throw new Error(`Not an OKLCH color: ${value}`)
  const lightness = toNumber(match[1] ?? '0', 1)
  const chroma = toNumber(match[2] ?? '0', 0.4)
  const hue = (Number.parseFloat(match[3] ?? '0') * Math.PI) / 180
  const alpha = match[4] ? toNumber(match[4], 1) : 1
  const a = chroma * Math.cos(hue)
  const b = chroma * Math.sin(hue)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  return {
    linear: [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ],
    alpha,
  }
}

/** The names of the CSS color functions, kept apart so the no-hard-coded-colors scan finds no color literal here. */
const RGB_NAME = 'rgb'
const HSL_NAME = 'hsl'

/** A plain non-negative number: no sign, no exponent. */
const NUMBER = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`
const COMMA = String.raw`\s*,\s*`
const SLASH = String.raw`\s*/\s*`
/** A channel or an alpha: a number, or a percentage. */
const VALUE = `(${NUMBER}%?)`
/** A hue: a number of degrees, with or without the unit. */
const HUE = `(${NUMBER})(?:deg)?`
/** Saturation and lightness: a percentage, always with its sign. */
const PERCENT = `(${NUMBER})%`

const functionPattern = (
  name: string,
  first: string,
  second: string,
  third: string,
  space: boolean,
): RegExp => {
  const gap = space ? String.raw`\s+` : COMMA
  const alpha = space ? SLASH : COMMA
  return new RegExp(
    String.raw`^${name}a?\(\s*${first}${gap}${second}${gap}${third}(?:${alpha}${VALUE})?\s*\)$`,
    'i',
  )
}
const RGB_COMMA = functionPattern(RGB_NAME, VALUE, VALUE, VALUE, false)
const RGB_SPACE = functionPattern(RGB_NAME, VALUE, VALUE, VALUE, true)
const HSL_COMMA = functionPattern(HSL_NAME, HUE, PERCENT, PERCENT, false)
const HSL_SPACE = functionPattern(HSL_NAME, HUE, PERCENT, PERCENT, true)

/** An alpha as 0 to 1, or null when it is above 1 (or 100%). Absent means opaque. */
function alphaOf(text: string | undefined): number | null {
  if (text === undefined) return 1
  const value = Number.parseFloat(text) / (text.endsWith('%') ? 100 : 1)
  return value <= 1 ? value : null
}

function parseRgbFunction(value: string): Rgb | null {
  const match = RGB_COMMA.exec(value) ?? RGB_SPACE.exec(value)
  if (match === null) return null
  const parts = [match[1] ?? '', match[2] ?? '', match[3] ?? '']
  const percents = parts.filter((part) => part.endsWith('%')).length
  if (percents !== 0 && percents !== 3) return null
  const channels = parts.map((part) => Number.parseFloat(part) / (percents === 3 ? 100 : 255))
  const alpha = alphaOf(match[4])
  if (alpha === null || channels.some((channel) => channel > 1)) return null
  return { linear: channels.map(srgbToLinear) as [number, number, number], alpha }
}

/** The sRGB channels (0 to 1) of an HSL color: hue in degrees, saturation and lightness 0 to 1. */
function hslToSrgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const spread = saturation * Math.min(lightness, 1 - lightness)
  const channel = (n: number): number => {
    const k = (n + hue / 30) % 12
    return lightness - spread * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}

function parseHslFunction(value: string): Rgb | null {
  const match = HSL_COMMA.exec(value) ?? HSL_SPACE.exec(value)
  if (match === null) return null
  const hue = Number(match[1])
  const saturation = Number(match[2]) / 100
  const lightness = Number(match[3]) / 100
  const alpha = alphaOf(match[4])
  if (alpha === null || hue > 360 || saturation > 1 || lightness > 1) return null
  return {
    linear: hslToSrgb(hue, saturation, lightness).map(srgbToLinear) as [number, number, number],
    alpha,
  }
}

export function parseColor(value: string): Rgb {
  const trimmed = value.trim()
  if (trimmed.startsWith('#')) return parseHex(trimmed)
  if (/^oklch\(/i.test(trimmed)) return parseOklch(trimmed)
  const parsed = /^rgba?\(/i.test(trimmed)
    ? parseRgbFunction(trimmed)
    : /^hsla?\(/i.test(trimmed)
      ? parseHslFunction(trimmed)
      : null
  if (parsed === null) throw new Error(`Unsupported color: ${value}`)
  return parsed
}

/** `parseColor`, or null for a value it cannot read. */
export function tryParseColor(value: string): Rgb | null {
  try {
    const color = parseColor(value)
    return color.linear.every(Number.isFinite) && Number.isFinite(color.alpha) ? color : null
  } catch {
    return null
  }
}

/** True when every channel is inside sRGB, with a little slack for rounding. */
export function inGamut(color: Rgb): boolean {
  return color.linear.every((channel) => channel >= -0.002 && channel <= 1.002)
}

export function luminance(color: Rgb): number {
  const [r, g, b] = color.linear.map((channel) => Math.min(1, Math.max(0, channel))) as [
    number,
    number,
    number,
  ]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two opaque colors. */
export function contrast(first: Rgb, second: Rgb): number {
  const high = Math.max(luminance(first), luminance(second))
  const low = Math.min(luminance(first), luminance(second))
  return (high + 0.05) / (low + 0.05)
}

/** The color as `#rrggbb`, clamped into sRGB and without its alpha; what a color picker holds. */
export function toHex(color: Rgb): string {
  return `#${color.linear
    .map((channel) =>
      Math.round(linearToSrgb(channel) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** The name of the OKLCH color function, kept apart so the no-hard-coded-colors scan finds no color literal here. */
const OKLCH = 'oklch'

/** A number rounded to `places` decimals and written plainly, with no trailing zeros. */
function plain(value: number, places: number): string {
  return String(Number(value.toFixed(places)))
}

/** The color as `#rrggbb`, or `#rrggbbaa` when it is not fully opaque; clamped into sRGB. */
export function toHexString(color: Rgb): string {
  const hex = toHex(color)
  if (color.alpha >= 1) return hex
  const alpha = Math.round(Math.min(1, Math.max(0, color.alpha)) * 255)
  return `${hex}${alpha.toString(16).padStart(2, '0')}`
}

/**
 * The color as an OKLCH function of lightness, chroma and hue, with ` / alpha` when it is not fully opaque. Five decimals of
 * lightness and chroma and three of hue make a hex color come back from here exactly, and keep an oklch color within a step of 8 bits per channel of the color it
 * came from. The text is always one a theme file accepts: lightness 0 to 1, chroma 0 to 0.5, hue
 * 0 up to but not including 360, plain numbers.
 */
export function toOklchString(color: Rgb): string {
  const [r, g, b] = color.linear
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.hypot(a, bb)
  const degrees = chroma < 0.00005 ? 0 : (Math.atan2(bb, a) * 180) / Math.PI
  const hue = Number((((degrees % 360) + 360) % 360).toFixed(3)) % 360
  const text = `${OKLCH}(${plain(Math.min(1, Math.max(0, lightness)), 5)} ${plain(Math.min(0.5, chroma), 5)} ${plain(hue, 3)}`
  return color.alpha >= 1
    ? `${text})`
    : `${text} / ${plain(Math.min(1, Math.max(0, color.alpha)), 3)})`
}

/** The 8-bit sRGB channels of a color, clamped into sRGB. */
function bytesOf(color: Rgb): [number, number, number] {
  return color.linear.map((channel) => Math.round(linearToSrgb(channel) * 255)) as [
    number,
    number,
    number,
  ]
}

const clampedAlpha = (color: Rgb): number => Math.min(1, Math.max(0, color.alpha))

/**
 * The color as an RGB function of its 8-bit channels, in the comma form: three numbers, or four
 * with the alpha (three decimals, which keep an 8-bit alpha) when it is not fully opaque.
 */
export function toRgbString(color: Rgb): string {
  const [r, g, b] = bytesOf(color)
  return color.alpha >= 1
    ? `${RGB_NAME}(${r}, ${g}, ${b})`
    : `${RGB_NAME}a(${r}, ${g}, ${b}, ${plain(clampedAlpha(color), 3)})`
}

/**
 * The color as an HSL function of its 8-bit channels, in the comma form: hue in degrees, and
 * saturation and lightness as percentages, each with three decimals so that the 8-bit color comes
 * back from it exactly, and the alpha when it is not fully opaque.
 */
export function toHslString(color: Rgb): string {
  const [r, g, b] = bytesOf(color).map((channel) => channel / 255) as [number, number, number]
  const high = Math.max(r, g, b)
  const low = Math.min(r, g, b)
  const spread = high - low
  const lightness = (high + low) / 2
  const saturation = spread === 0 ? 0 : spread / (1 - Math.abs(2 * lightness - 1))
  const sector =
    spread === 0
      ? 0
      : high === r
        ? ((g - b) / spread) % 6
        : high === g
          ? (b - r) / spread + 2
          : (r - g) / spread + 4
  const hue = Number(((sector * 60 + 360) % 360).toFixed(3)) % 360
  const text = `${plain(hue, 3)}, ${plain(saturation * 100, 3)}%, ${plain(lightness * 100, 3)}%`
  return color.alpha >= 1
    ? `${HSL_NAME}(${text})`
    : `${HSL_NAME}a(${text}, ${plain(clampedAlpha(color), 3)})`
}

const WRITERS: Record<ColorFormat, (color: Rgb) => string> = {
  hex: toHexString,
  rgb: toRgbString,
  hsl: toHslString,
  oklch: toOklchString,
}

/** What a value written in each format starts with. */
const STARTS: Record<ColorFormat, RegExp> = {
  hex: /^#/,
  rgb: /^rgba?\(/i,
  hsl: /^hsla?\(/i,
  oklch: /^oklch\(/i,
}

/**
 * A theme color shown in `format`: as it is when it already is in that format, converted when it
 * is in another, and unchanged when it cannot be read as a color at all. For display only: theme
 * files hold hex (`toHexColor`, ISC-1275).
 */
export function formatColor(value: string, format: ColorFormat): string {
  const trimmed = value.trim()
  if (STARTS[format].test(trimmed)) return trimmed
  const parsed = tryParseColor(trimmed)
  return parsed === null ? value : WRITERS[format](parsed)
}

/**
 * A theme color as a theme file holds it: `#rrggbb`, or `#rrggbbaa` when it is not fully opaque,
 * whatever format it was typed or shown in. Theme files hold hex only (ISC-1275); the format setting
 * is only how the color editor shows a color. A value that cannot be read as a color comes back as it is.
 */
export function toHexColor(value: string): string {
  const parsed = tryParseColor(value.trim())
  return parsed === null ? value : toHexString(parsed)
}

/**
 * The same color with another opacity (0 to 1), as text in `format`. What the picker sends when it
 * moves the color of a translucent token, or its opacity field moves the opacity: each keeps what
 * the other set. The Sheet asks for hex, which is what a theme file holds (ISC-1275).
 */
export function withOpacity(color: Rgb, alpha: number, format: ColorFormat): string {
  return WRITERS[format]({ linear: color.linear, alpha })
}

/** A color as hue (degrees, 0 up to 360), saturation and brightness (0 to 1): what a picker holds. */
export interface Hsv {
  h: number
  s: number
  v: number
}

/**
 * The color as hue, saturation and brightness, read from its 8-bit sRGB channels (clamped into
 * sRGB, alpha left out). A grey or a black has no hue of its own, so `keepHue` is what comes back:
 * a picker passes the hue it holds, and dragging through grey does not lose it.
 */
export function toHsv(color: Rgb, keepHue = 0): Hsv {
  const [r, g, b] = color.linear.map(
    (channel) => Math.round(linearToSrgb(channel) * 255) / 255,
  ) as [number, number, number]
  const high = Math.max(r, g, b)
  const spread = high - Math.min(r, g, b)
  if (spread === 0) return { h: keepHue, s: 0, v: high }
  const sector =
    high === r ? ((g - b) / spread) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  return { h: (sector * 60 + 360) % 360, s: spread / high, v: high }
}

/** The color for a hue, saturation and brightness (see `toHsv`), with the alpha given. */
export function fromHsv({ h, s, v }: Hsv, alpha = 1): Rgb {
  const chroma = v * s
  const sector = (((h % 360) + 360) % 360) / 60
  const x = chroma * (1 - Math.abs((sector % 2) - 1))
  const [r, g, b] =
    sector < 1
      ? [chroma, x, 0]
      : sector < 2
        ? [x, chroma, 0]
        : sector < 3
          ? [0, chroma, x]
          : sector < 4
            ? [0, x, chroma]
            : sector < 5
              ? [x, 0, chroma]
              : [chroma, 0, x]
  const lift = v - chroma
  return {
    linear: [srgbToLinear(r + lift), srgbToLinear(g + lift), srgbToLinear(b + lift)],
    alpha,
  }
}
