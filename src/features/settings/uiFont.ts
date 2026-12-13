import { cssFamilyList } from '@/lib/fontPresets'
import { settings, type Settings } from '@/lib/settings'

/**
 * The font and size of the window around the document, from `ui.*` in settings.json. They reach the
 * page as two custom properties on the root, so everything that is drawn there follows, portaled
 * menus, popovers, tooltips, dialogs, toasts and the command palette included: `--font-sans` is the
 * family every utility and the body read, and `--ui-font-size` is the base of the type scale
 * (`styles/tokens.css`). The document fonts are another set (`fonts.*`, drawn from the font
 * presets) that this never touches (ISC-1200, ISC-1203).
 */

/** The family `--font-sans` has in `tokens.css`, which an empty `ui.fontFamily` keeps. */
export const UI_FONT_FALLBACK = "'Inter Variable', system-ui, 'Segoe UI', sans-serif"

/** The custom properties set on the root. */
export const UI_FONT_VARIABLES = { family: '--font-sans', size: '--ui-font-size' } as const

/**
 * The stack for what was written: a family or a list is quoted (a bundled display name expands to
 * its variable face) and followed by the built-in stack, so a name that is not installed falls back
 * cleanly. Empty is the built-in stack.
 */
export function uiFontStack(written: string): string {
  const own = cssFamilyList(written)
  return own === '' ? UI_FONT_FALLBACK : `${own}, ${UI_FONT_FALLBACK}`
}

/** Every custom property and its value, for the settings given. */
export function uiFontVariables(
  ui: Readonly<Pick<Settings['ui'], 'fontFamily' | 'fontSize'>> = settings.ui,
): Record<string, string> {
  return {
    [UI_FONT_VARIABLES.family]: uiFontStack(ui.fontFamily),
    [UI_FONT_VARIABLES.size]: `${String(ui.fontSize)}px`,
  }
}

function root(): HTMLElement | undefined {
  return typeof document === 'undefined' ? undefined : document.documentElement
}

/**
 * Sets the properties on the root from the live settings. Without a page (the store also runs in
 * tests that have none) there is nothing to set. Setting a property to the value it has costs
 * nothing, so no change is tracked.
 */
export function updateUiFont(target: HTMLElement | undefined = root()): void {
  if (target === undefined) return
  for (const [name, value] of Object.entries(uiFontVariables())) {
    target.style.setProperty(name, value)
  }
}

/** Takes the properties off the root, for a test. */
export function resetUiFont(target: HTMLElement | undefined = root()): void {
  if (target === undefined) return
  for (const name of Object.values(UI_FONT_VARIABLES)) target.style.removeProperty(name)
}
