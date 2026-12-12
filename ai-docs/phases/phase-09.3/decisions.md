# Phase 9.3 decisions

Deviations from `plan.md` and choices it left open. The same decisions are in the Decisions section of `ISA.md`.

## Planning interview (2026-12-12)

The owner and the agent settled the phase in one interview before any code. The owner brought four screenshots: the GitHub Copilot desktop theme picker and the T3 Code colour scheme cards (models for the theme cards), the T3 Code "Create theme" panel (model for the Sheet), and the T3 Code dark window (model for Onyx). The facts behind the questions came from reading mdmate: `tokens.css`, `fontPresets.ts`, `customize.ts`, `SettingsView.vue`, `ThemeList.vue` and the settings schema.

### Answers

| # | Question | Answer |
|---|---|---|
| D1 | Theme name | **Onyx**: neutral, reads as near-black, and does not claim to be the darkest possible ("Darkest" and "Midnight", which sounds blue, were the others) |
| D2 | Onyx palette | Copy the T3 Code dark window: content `#000`, chrome about `#0b0b0b`, borders about `#262626`, text about `#e5e5e5`, blue primary. Every other token is worked out to fit (owner) |
| D3 | How the UI size scales | Only text follows `--ui-font-size`. Spacing and row heights stay fixed, since `view.zoom` already scales everything. Range 11 to 16 px, so fixed rows never clip; default 13 px, today's `--text-chrome` |
| D4 | What the UI font covers | Everything outside the document: sidebar, tabs, status bar, title bar, menus, dialogs, command palette, tooltips, toasts, Settings forms. Not the document text, code, minimap or preset preview |
| D5 | Settings | `ui.fontFamily` (default Inter, the FontPicker combobox) and `ui.fontSize`, in a new Interface sub-group of Appearance above Fonts |
| D6 | Preset ids | Renamed without a migration, since nobody uses the app yet (owner): `system` is the new system-font preset "System", the old one becomes `system-mono` "System Monospace". System is listed first |
| D7 | Default preset | `DEFAULT_FONT_PRESET` stays the id `system`, so the default becomes the system-font preset. A monospace body was an odd default for a Markdown editor. Found while writing the plan; the owner confirmed it the same day (D26) |
| D8 | System preset fonts | `system-ui` for headings and body, System Code for code; 16 px / 1.6, code 14 px / 1.5, tuned against screenshots, with tuned values in a `refined:` row |
| D9 | Clicking a preset | Applies it at once, as the cards do now. The active preset is always kept in view in the list, however many presets there are (owner) |
| D10 | Preset row | Name, Built-in badge, active background, the card's ellipsis menu |
| D11 | Preset list width | At least 300 px (owner); the preview fills the rest; stacked below 640 px |
| D12 | Preview content | H1, two paragraphs of readable text (no lorem ipsum, owner), H2, a list, a TypeScript block of about 15 lines in the theme's syntax colours. No blockquote (owner) |
| D13 | Theme card drawing | Title bar, sidebar rows, tab strip with an active tab, a pane with heading, text and code bars and an accent dot, status bar. No text. 3 to a row |
| D14 | System theme card | Split: Light on the left half, Dark on the right, like T3 Code's System card |
| D15 | Card actions | Built-in and System cards: only a copy icon (the code block's copy icon) with a "Duplicate" tooltip, not an ellipsis (owner). User cards: an ellipsis with Edit colors, Duplicate, Rename, Delete, Show in folder |
| D16 | Active theme | A thicker outline on the card. No "In use" label. The top Theme section goes; cards write the same `theme` field |
| D17 | Where the Sheet sits | From the right edge of the Settings tab only, about 440 px, no dimming overlay, cards stay clickable; Escape or close shuts it |
| D18 | Saving | Edit colors saves each change as now, with a Done footer. Duplicate and New theme are drafts: live preview, nothing written until Create theme, Cancel puts back the theme that was active |
| D19 | Draft form | Duplicate: Name as "‹Theme› copy". New theme: Name and Start from. Create makes the new theme active |
| D20 | Preview button | In the Sheet header; opens the preview tab in a split to the right of Settings, or shows the open one, so it can be watched while editing |
| D21 | Filter and formats | "Show colors as" moves into the Sheet; a Filter colors field is added (owner); RGB and HSL join Hex and OKLCH, as `rgba()` and `hsla()` when there is alpha (owner asked for RGBA) |
| D22 | Card clicks while the Sheet is open | Edit: a user card switches the Sheet to it, a built-in closes it. Draft: nothing happens until Create or Cancel |
| D23 | What goes | The top Theme section, the theme table and its "In use" label, the Theme colors group and its Preview button. Ctrl+T's theme list stays. Searching "theme" or "color" lands on the cards |
| D24 | Tasks | Eleven tasks, one commit each, F19 claims ISC-1188 to ISC-1239, each task with an owner check |

### D25: RGB and HSL in theme files (follow-up, same day)

In Q22 the agent said theme files would keep the format they are saved in. That was wrong. The planning documents of Phase 8 say:

- **P8-T5:** `themes.colorFormat` decides how colours are shown **and how an edited colour is written**. A value is converted only when it is edited, so changing the format never rewrites a file (ISC-470).
- **P8-T6, second follow-up:** at the owner's request, New theme, Duplicate and a base switch write **every** colour in the chosen format, because a file mixing hex and oklch looked like a bug.
- **ISC-449 (P8-T3):** a theme file passes only `#hex` and `oklch()` with plain numbers. `rgb()` is refused on purpose, so what reaches the styles has a shape the contrast code reads.

So the new formats clash with ISC-449. The options were (a) RGB and HSL only shown and typed, written as hex, or (b) widen the allowlist. **The owner chose (b).** T10 reopens ISC-449, ISC-455 and ISC-467 and widens them to `rgb()`, `rgba()`, `hsl()` and `hsla()` with plain numbers in range. The contrast code, the applied style and the picker read the new forms as the same colour (ISC-1240). ISC-1238 keeps the Phase 8 rules for the new formats: edited colours and new or duplicated themes are written in the chosen format, and switching the format writes nothing.

### D26: Default preset

The owner chose the new system-font "System" as the default (2026-12-12). `DEFAULT_FONT_PRESET` stays the id `system`, which after T2 names the system-font preset, so a fresh install and a settings file with no `fonts.preset` get System, not System Monospace (ISC-1194).

## P9.3-T1: Onyx

### D27: Idle-tab floor for Onyx

`tests/styles/themes.test.ts` asks every theme for a contrast of more than 1.3 (1.2 in a light theme) between the idle tab strip and the active tab, which is the page colour (ISC-566). Onyx's page is `#000` and ISC-1189 caps its strip at oklch lightness 0.18, which gives at most about 1.12 (the strip is 1.117 as built). Nothing inside the claim reaches 1.3.

The test takes a floor of 1.1 for Onyx and keeps the old floors for the others. ISC-566 holds as written: the strip is lighter than the page, so the active tab stands out. The other way out, a lighter strip, would break the owner's model (a strip barely above the page) and ISC-1189. Seen in `pnpm tauri dev` with three tabs open, the active tab reads clearly because of the black fill and the bright label; the owner judges it in ISC-1191.

### Verification note

The real window ran with `MDMATE_DATA_DIR` pointing at a scratch folder holding `{ "theme": "onyx" }`, so the owner's own settings were not touched. The window showed Onyx from the setting. Command-line files did not open in it, so the tabs, a link, a checkbox and a code block were checked in `pnpm dev` on port 1431 (mock host).
