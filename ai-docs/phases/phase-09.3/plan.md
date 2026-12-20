# Phase 9.3: Settings polish

**Goal:** the look of Flitmark is picked from drawn theme cards and tuned in one side sheet, the font presets are browsed as a list beside a bigger preview, the UI text has its own family and size, and a near-black theme (Onyx) and a system-font preset join the built-ins.

**Why now:** the owner asked for it on 2026-12-12, after Phase 9.2 and before the release work in Phase 10. The design was settled in one interview the same day; `decisions.md` keeps every answer and its reason, and the ISA's Decisions section has the same choices.

## How the phase runs

- **One task, one commit.** Tasks are `P9.3-T1` to `P9.3-T11`, with the subject `[P9.3-Tn] Short imperative description`.
- **Claims first.** F19 (Settings polish) is written open in `ISA.md` with this plan (ISC-1188 to ISC-1240, and ISC-449, ISC-455 and ISC-467 reopened for T10). Each task's commit sets its claims to `[x]`. A probe fails on the old code first.
- **Order:** T1, T2, T3 and T5 do not depend on each other and run in the order listed. T4 needs T3, T6 needs T5, T8 needs T7, and T9 and T10 need T8. T11 is last.
- **Owner checks.** Each task ends with one `manual` claim the owner closes in the real window. T11 is the walk through the whole phase.
- **Tooltips** are the shadcn tooltip, never a native `title` (the scan test fails on one).
- **Branch:** `feat/phase-09.3-settings-polish`.

## P9.3-T1: Onyx theme

**The change:** a fifth built-in theme, `src/styles/themes/onyx.css`, registered in `src/lib/builtinThemes.ts` beside dark, light, sepia and monochrome. It is modelled on the T3 Code dark theme the owner showed: content `#000`, title bar, sidebar, tab strip and status bar about `#0b0b0b`, borders about `#262626`, text about `#e5e5e5`, muted text a neutral gray, and a blue primary and link colour. Every other token (code, syntax, git colours, checkbox, highlight, handle, minimap, scrollbars) is worked out to sit with these, neutral gray with no tint.

**Tests:** the built-in theme tests (token parity, sRGB gamut, contrast pairs) take Onyx in their list; new `tests/styles/onyxPalette.test.ts` holds the surface rule. The handle contrast band of ISC-1184 applies to Onyx too.

**Done when:** `pnpm check` and `pnpm test:web` are green, and Onyx has been looked at in `pnpm tauri dev` with a screenshot. Closes ISC-1188 to ISC-1190; ISC-1191 is the owner's.

## P9.3-T2: System and System Monospace presets

**The change:** in `src/lib/fontPresets.ts` the current `system` preset becomes `system-mono`, labelled "System Monospace", with the same fonts and sizes. A new `system` preset, labelled "System", uses `system-ui` for headings and body (Segoe UI on Windows, SF Pro on macOS, the desktop font on Linux) and System Code for code. Start at body 16 px / 1.6 and code 14 px / 1.5 with the usual heading scale and an inline code scale measured like the others, then tune against screenshots; tuned values go in a `refined:` row. System is first in the list, then System Monospace. `DEFAULT_FONT_PRESET` stays `system`, which now means the system-font preset: the owner chose System as the default (decisions.md, D7 and D26). No migration: the app has no users yet.

**Tests:** `tests/lib/fontPresets.test.ts`, `tests/lib/settingsFile.test.ts` and `tests/lib/fontPresetFile.test.ts` (a user preset made from the default still loads).

**Done when:** `pnpm check` and `pnpm test:web` are green. Closes ISC-1192 to ISC-1194; ISC-1195 is the owner's.

## P9.3-T3: UI type scale

**The change:** `tokens.css` gets `--ui-font-size: 13px`. `--text-chrome` and every Tailwind text size the chrome uses (`text-xs`, `text-sm`, `text-base`, `text-lg`, and the one `text-[11px]`, which becomes a named size) are redefined in `@theme` as `calc(var(--ui-font-size) * ratio)`, with ratios that give today's sizes at 13 px. Spacing, row heights and the tab strip stay fixed. A new `ui-text-tokens` rule in `scripts/check-arch.mjs` refuses a fixed font size in chrome files; the document surfaces (editor, preview, minimap, preset preview, theme card drawing) are exempt, and must not take the scaled sizes. Check the editor and preview do not use the Tailwind text classes the change redefines.

**Tests:** new `tests/styles/uiTypeScale.test.ts` (computed sizes at 13 px, document sizes unchanged at 11 and 16), `tests/scripts/checkArch.test.ts` for the new rule. In a browser under `pnpm dev`, set the variable to 11 and 16 px and check no label clips.

**Done when:** `pnpm check` and `pnpm test:web` are green and the 11 / 16 px screenshots show nothing clipped. Closes ISC-1196 to ISC-1199.

## P9.3-T4: UI font settings

**The change:** two settings, `ui.fontFamily` (default `Inter`, empty means Inter) and `ui.fontSize` (whole numbers 11 to 16, default 13). They sit in a new Interface sub-group of Appearance, above Fonts. The family uses the same `FontPicker` combobox as the body font, with Inter as its default label, and is formatted with `formatFontFamily`. Both apply live by setting `--font-sans` and `--ui-font-size` on the root, so portaled menus, popovers, tooltips, dialogs, toasts and the command palette follow. Document fonts come from the presets and do not change.

**Tests:** `tests/lib/settingsFile.test.ts` (accepted and refused values), new `tests/features/settings/uiFont.test.ts` (root variables, portaled surfaces), `tests/features/settings/settingsView.test.ts` (rows, sub-group, search).

**Done when:** `pnpm check` and `pnpm test:web` are green. Closes ISC-1200 to ISC-1203; ISC-1204 is the owner's.

## P9.3-T5: Preset list and preview

**The change:** `FontPresetCards.vue` becomes a two-column section (rename the component to fit). The left column, at least 300 px wide, has the filter and New preset above a scrolling list. A row shows the name, a Built-in badge for built-ins and the ellipsis menu the card had (Rename, Duplicate, Delete, Open folder). The active row has the selected background. A click or Enter applies the preset. New preset puts its form in the left column in place of the filter and the button. The right column shows the preview of the active preset, the content a card shows today. The list is as tall as the preview and scrolls inside itself, and the active row is scrolled into view on open, after applying, after filtering and after creating (the T41 scroll-into-view moves to the list). Below 640 px of Settings width the columns stack.

**Tests:** new `tests/features/settings/fontPresetList.test.ts`; update the card tests it replaces.

**Done when:** `pnpm check` and `pnpm test:web` are green, with screenshots at 1200 px and 600 px. Closes ISC-1205 to ISC-1209; ISC-1210 is the owner's.

## P9.3-T6: Bigger preset preview

**The change:** the preview content grows: an H1, two paragraphs of real, readable English (a short note about something concrete, no lorem ipsum) with bold, italic, a link and inline code, an H2, a short list, and a TypeScript block of at least 15 lines. No blockquote. The code is highlighted with the same highlight tags the editor uses, so it takes the theme's syntax token colours and follows a theme switch. Fonts, sizes, line heights and heading scale are the preset's; the UI font settings do not reach it.

**Tests:** new `tests/features/settings/presetPreview.test.ts`.

**Done when:** `pnpm check` and `pnpm test:web` are green, with a screenshot in two themes. Closes ISC-1211 to ISC-1213; ISC-1214 is the owner's.

## P9.3-T7: Theme cards

**The change:** the Themes part of Appearance becomes a grid of cards, 3 to a row at desktop width, wrapping. Each card draws a small app in that theme's colours: title bar, sidebar with row bars, tab strip with one active tab, a pane with a heading bar, text bars, a code bar and an accent dot, and a status bar. There is no text in the drawing, only bars (the GitHub Copilot and T3 Code cards are the models). Draw it from the theme's resolved tokens, as `MiniApp.vue` does for the preview tab. The System card draws Light on its left half and Dark on its right. The footer shows the name. Built-in and System cards have a copy icon (the one the code block copy button uses) with a "Duplicate" tooltip. User cards have an ellipsis menu with Edit colors, Duplicate, Rename, Delete and Show in folder. A click or Enter applies the theme by writing `theme`. The active card has a thicker outline in the ring colour, and the "In use" label is gone. The top Theme section and the theme table are removed. Ctrl+T's theme list is unchanged. Until T8 and T9, Edit colors, Duplicate and New theme keep their current editors and forms below the grid.

**Tests:** new `tests/features/themes/themeCards.test.ts`; `tests/features/settings/settingsView.test.ts` for search; the native-title scan.

**Done when:** `pnpm check` and `pnpm test:web` are green, with a screenshot of the grid in two themes. Closes ISC-1215 to ISC-1220; ISC-1221 is the owner's.

## P9.3-T8: Theme Sheet: edit colours

**The change:** add the shadcn-vue Sheet with `add sheet` (never `init`; the generated file gets its `ts-nocheck` line with a reason). The Sheet opens from the right edge of the Settings tab only, not over the whole window, about 440 px wide, with no dimming overlay, so the cards stay visible and clickable. It has a header, a scrolling body and a footer, like the T3 Code panel. Edit colors on a user card opens it with: header (theme name, Preview, close); body (Show colors as, a new Filter colors field, the colour groups of `ThemeColors.vue`); footer (Done). Each change saves to the file as it does now. Escape, close and Done close it. Filter colors matches token labels and names in any case and hides empty groups. Preview opens the theme preview tab in a split to the right of the Settings pane, or shows it if it is already open. While editing, a click on another user card switches the Sheet to that theme (and applies it). A click on a built-in card applies it and closes the Sheet. The Theme colors group and its Preview button leave the page.

**Tests:** new `tests/features/themes/themeSheet.test.ts`; `settingsView.test.ts` for the removed group.

**Done when:** `pnpm check` and `pnpm test:web` are green, with a screenshot of the Sheet open beside the cards. Closes ISC-1222 to ISC-1228; ISC-1229 is the owner's.

## P9.3-T9: Theme Sheet: Duplicate and New theme drafts

**The change:** Duplicate (copy icon or menu item) and New theme (a button below the grid) open the Sheet in draft mode. The form sits at the top of the body: Name, filled as "‹Theme› copy" for Duplicate; Name and Start from for New theme. The colours are listed below it. Colour changes preview live on the app, but nothing is written until Create theme. The footer has Cancel and Create theme. Cancel, Escape and close drop the draft and put back the theme that was active. Create writes the file with every colour, makes it the active `theme`, and switches the Sheet to Edit for it. An empty or taken name shows its message inline, as today, and Create writes nothing. While a draft is open, card clicks do nothing. The old inline forms go.

**Tests:** new `tests/features/themes/themeDraft.test.ts`.

**Done when:** `pnpm check` and `pnpm test:web` are green. Closes ISC-1230 to ISC-1234; ISC-1235 is the owner's.

## P9.3-T10: RGB and HSL colour formats

**The change:** `ColorFormat` becomes `hex | rgb | hsl | oklch`. RGB is shown as `rgb(r, g, b)`, or `rgba(r, g, b, a)` when alpha is below 1, and HSL likewise. Show colors as in the Sheet offers the four. The Phase 8 writing rules carry over (decisions.md, D25): an edited colour, and every colour of a new or duplicated theme, is written in the chosen format; switching the format writes nothing (ISC-470).

**The security part:** the theme-file allowlist (`checkThemeColor`, ISC-449) widens to `rgb()`, `rgba()`, `hsl()` and `hsla()` with plain numbers in range: channels 0 to 255, or 0 to 100 % for saturation and lightness, hue 0 to 360, alpha 0 to 1. No `var()`, `calc()`, named colours, `none`, or extra arguments. Accept both the comma form and the space form with `/ alpha` when reading, and write the comma form. Every place that parses a theme colour (contrast in `lib/color.ts`, the applied style, `toHsv` for the picker) reads the new forms as the same 8-bit colour. Test the allowlist with hostile values first, before any writer produces the new forms.

**Tests:** new `tests/lib/colorFormat.test.ts` with a round-trip property test over random sRGB colours with and without alpha; `tests/lib/themeFile.test.ts` (ISC-449 hostile inputs), `tests/lib/color.test.ts` (ISC-1240), `settingsFile.test.ts`, `themeColors.test.ts`, `themeSheet.test.ts`.

**Done when:** `pnpm check` and `pnpm test:web` are green. Closes ISC-449, ISC-455, ISC-467 (reopened) and ISC-1236 to ISC-1238, ISC-1240.

## P9.3-T11 to T14: Findings from the owner's walk

The owner walked the phase in the real window and asked for these (grill-me interview, 2026-12-12). The walk task is gone: new findings become tasks after T14, and the owner closes ISC-1239 when they are done.

**T11, Themes section.** `theme` defaults to `system` (nobody uses the app yet, so the default can change). Order: System, Dark, Light, Onyx, Sepia, Monochrome, then the user's by name. Cards about 30% narrower on a full-width pane with a minimum width, and wider gaps. The card in use has a 2px outline at a 4px offset. The picture gets a dirty dot on its active tab, in the theme's own color for the real marker. The footer shows the five swatches of the old table after the name (System: Light and Dark halves). Closes ISC-1241 to ISC-1246.

**T12, Fonts section.** The list column is about 16rem. A row is two lines: name, Built-in badge, menu; then the font combination (truncated on the left) and the size on the right (never truncated). At most 6 rows show, then it scrolls, and the selected row is in view when the tab loads. The preview is the small card of before 9.3, as tall as the list column: one heading, a short paragraph with inline code, a short highlighted TypeScript function, no scrolling (the bottom edge clips if a huge preset does not fit); its footer text moves to the rows. The row outline is the card's at a 2px offset. New preset and Filter are the same height. Built-in presets lose Open folder. Closes ISC-1247 to ISC-1251.

**T13, Sheet.** Preview keeps the Sheet and a draft open (the Settings view must not unmount for the split; leaving the Settings tab still drops a draft, D35). Token names right-aligned; about 2rem between color groups. Closes ISC-1252 and ISC-1253.

**T14, Contrast and details.** Find which Settings and Sheet action buttons show a white label on the primary color and make them match the Comfort and Compact "on" state; a test checks every built-in theme. Inline code in System is no larger than body text. Comfort and Compact labels are centered. Closes ISC-1254 to ISC-1256.

**Done when:** `pnpm check`, `pnpm test:web` and `pnpm check:rust` are green for each task, which is committed on its own.

## P9.3-T15 to T18: Second list from the owner's walk

The owner sent these after T14 (2026-12-14). Each task is verified in the real browser, reviewed by the advisor and committed on its own.

**T15, Fonts.** The list column goes from 16rem to 24rem. The list box is as tall as 7 rows (one more than 6) at any count, with empty space under fewer rows. The specimen paragraph is longer. The specimen takes `applyDensity(preset, density)`, so Compact shows Compact sizes. The System preset's body size goes from 16 to 17 (Compact follows: 15). Closes ISC-1257 to ISC-1261.

**T16, Themes section.** Card gaps double (the T11 gap was `gap-6`, 1.5rem, so they become 3rem). The grid chooses the number of columns from the pane width: at least 3 whenever 3 cards at the smallest width fit with their gaps, and the cards shrink to make that room rather than leave it empty; they never exceed 20rem. New theme moves out from under the cards into the Themes heading row, right-aligned like the Density toggle. Closes ISC-1262 to ISC-1264.

**T17, Colors.** Dark and Light take Onyx's `--primary` and `--primary-foreground`; System follows because it is those two. The built-in contrast test must still pass. The status bar gets a 1px top border in the color of the split between panes. Closes ISC-1265 and ISC-1266.

**T18, Sheet.** Start from becomes the Select of New preset. Show colors as becomes a toggle group like Comfort and Compact. The Hide contrast warnings switch sits right-aligned on its label's line. The "Based on" text goes. The Filter colors field gets a search icon like the preset filter. Lines go between groups only (one closing each group), and the groups are 4rem apart. Closes ISC-1267 to ISC-1272.

## P9.3-T19 to T22: Third list from the owner's walk

The owner sent these after T18 (2026-12-14), and a grilling round settled the open questions. Each task is verified in the real browser, reviewed by the advisor and committed on its own.

**T19, Font preview.** An empty line after the heading and after the paragraph. If room is left under the code block: one more paragraph, and a link inside one of the paragraphs. If the stacked card clips, the code sample is cut, not the paragraphs. Closes ISC-1273 and ISC-1274.

**T20, Hex only.** Theme files always get hex (`#rrggbbaa` with transparency), whatever `themes.colorFormat` says. A color typed into the Sheet in any of the four formats is converted on save. Files that already hold other formats are left alone. The Show colors as hint says it is display only. Closes ISC-1275 to ISC-1277.

**T21, Colors and bars.** Dark's primary goes from lightness 0.68 to about 0.74; Light's to the lightest value that keeps 4.5:1 on its page (about 0.56); Onyx is untouched. The status bar gets 3px of padding above and below (24px to 30px). Onyx's shared code tokens (inline code and blocks) go lighter, about 0.25 for the background and 0.38 for the border. Onyx's tab strip goes lighter so the selected tab (the page color) stands out. Closes ISC-1278 to ISC-1281.

**T22, New themes.** Fjord (T3 Code's Ocean) and Moss (its Grove), dark only, read from T3 Code's Duplicate panel by computer use if it works, else from the screenshots, mapped onto every Flitmark token and held to the contrast contract (deviations from T3's colors are reported). Card order: System, Dark, Light, Onyx, Monochrome, Sepia, Fjord, Moss; the theme choice list follows it. Closes ISC-1282 to ISC-1284.

**T23, Four cards at most.** The theme card grid drops its container-query steps above 74rem, so a row holds four cards at most (five at 93rem up to eight at 150rem are gone). Closes ISC-1285.

**T24, Settings width.** The content of every Settings category sits in one wrapper no wider than four theme cards in a row (token `--spacing-settings`, 90rem). Closes ISC-1286.

**T25, Toggle-group corners.** The outer corners of Comfort/Compact, Hex/RGB/HSL/OKLCH and the like get the radius of a Button of the same size. Closes ISC-1287.

**T26, Font preview text.** Developer-focused text, the code block as short as it is, enough of it that the card is full on a maximized full HD window. Closes ISC-1288.

**T27, Font combinations.** Research four combinations of three open-source Google Fonts (headings, body, code) and show them in a single-file page under `.docs` so the owner picks three for new presets. Closes ISC-1289; adding the presets is a later task.

## P9.3-T28 to T31: Fifth list from the owner's walk

The owner looked at T24 to T27 ("everything looks great"), closed ISC-1239, picked Almanac, Blueprint and Gazette from the page, and asked for these. Verified in the real browser on the mock host, reviewed by the advisor, committed in one range because the docs hunks are shared.

**T28, Three presets.** Almanac, Blueprint and Gazette join the built-in presets after Journal, at the page's sizes and line heights (18 / 1.65, 17 / 1.6, 18 / 1.6), their nine fonts bundled from Fontsource and their notices in `public/fonts-LICENSE.txt`. Closes ISC-1292 and ISC-1293.

**T29, Preview.** The card scrolls, with its scrollbar shown only while it scrolls, and its title reads "Preset Preview: <name>". Closes ISC-1290 and ISC-1294.

**T30, Row icons.** A gray lock icon after the name of a built-in preset replaces the Built-in label (tooltip Built-in). A built-in row gets the Duplicate icon button of the theme cards and no menu. The user's preset menus and the theme cards' menus use the vertical ellipsis. Closes ISC-1295 to ISC-1297.

**T31, Group order.** The theme cards come before the Window group: Interface, Fonts, Themes, Window. Closes ISC-1291; ISC-1239 is closed on the owner's word.

## P9.3-T32 to T35: Sixth list from the owner's walk

The owner walked T28 to T31 ("everything looks great") and sent these. Verified in the real browser on the mock host, reviewed by the advisor and committed in one range.

**T32, Presets and menus.** The presets are listed by name. The folder item of a preset menu reads Show in folder. In a theme card's menu Show in folder comes before a separator and Delete. Every item of both menus has an icon. Closes ISC-1298 to ISC-1301.

**T33, Lock on theme cards.** Built-in cards, System included, show the gray lock with the Built-in tooltip after their names. Closes ISC-1302.

**T34, Zoom is ui.zoom.** The setting moves from the Window group to Interface and is renamed `ui.zoom`. Closes ISC-1303.

**T35, Outline.** 3px on the preset row and the card in use. Closes ISC-1304.

## P9.3-T36 to T37: Seventh list from the owner's walk

The owner walked T32 to T35 ("all look good") and sent these. Verified in the real browser on the mock host, reviewed by the advisor and committed in one range.

**T36, Start from.** A new theme starts on "The theme in use", the first option, and the rest are every theme by name, System and the user's included. Closes ISC-1305 to ISC-1307.

**T37, Theme card footer.** The squares are centered in the footer, a name too long for its half is cut with an ellipsis and shows whole on hover, and a card too narrow for the squares drops them. Closes ISC-1308 to ISC-1310.

## P9.3-T38: Reveal the active tab in the sidebar

The owner asked for the equivalent of Reveal in Sidebar on every tab selection, with a setting that is on by default, as in VS Code (`explorer.autoReveal`, default true; it also takes `false` and `focusNoScroll`, which ours leaves out). Settled with the owner before any code; the choices are in `ISA.md` (2026-12-14, T38) and D54.

**T38, Auto-reveal.** Closes ISC-1311 to ISC-1319.

- **Setting.** `workspace.autoReveal`, boolean, default true, a switch in Files right after Hidden names ("Reveal the active file in the sidebar": "Select the file of the active tab in the file tree and open the folders above it."). Added to the settings schema, the defaults, the settings.json template and the row list, with the check that a file leaving it out reads true.
- **When.** Whenever the active file of the focused pane changes: a tab click, Ctrl+Tab, opening a file, closing the tab in front of it, moving focus to another pane, and a restored session once the tree has listed its folders. One watcher on the focused pane's active tab path in the workbench, calling a new `autoRevealPath()` beside `revealPath` in `features/tree/store.ts`.
- **What it does.** Opens the folders above the file, selects its row (replacing any selection) and scrolls it into view. It leaves other open folders open.
- **What it never does.** Show or switch the sidebar, move the keyboard focus, warn, or act on a file outside every open folder, hidden by name or untitled. It skips while a rename box or a drag is open in the tree.
- **The menu item stays as it is.** `revealTabInSidebar` still shows the sidebar and warns for a hidden file, and works with the setting off.
- **Watch (settled).** `requestScroll` was heard only by a tree that was drawn, and the sidebar draws no tree while it is hidden or on Outline or Search. The tree now tells the store when it is drawn (`setTreeDrawn`), the store keeps the last request made while it was not (`takeUnheardScroll`) and the tree meets it as it is drawn. A restored session is met by watching the open folders as well as the active file (ISC-1313).
- **Tests.** `tests/features/autoReveal.test.ts` for the nine claims, `tests/lib/settingsFile.test.ts` and `tests/features/settingsRows.test.ts` for the key and row, `tests/workbench/tabMenu.test.ts` for the menu item unchanged; each claim gets a break test. Real browser on the mock host: switch tabs between files in nested folders, with the sidebar on Folders, on Outline and hidden.

## P9.3-T39: Toggle command for the auto-reveal

The owner found no toggle command for `workspace.autoReveal` after T38. **T39.** Closes ISC-1320.

- **Command.** `view.toggleAutoReveal`, "Toggle Reveal Active File in Sidebar" (the words of the setting's label, in its order, so the palette search finds it by either), View group, no key, state is `workspace.autoReveal`. Built like Toggle Center Diagrams: `ToggleKey` in `src/features/settings/quick.ts` gains the key, so the flip goes through the Settings screen's own path.
- **Not in the app menu**, by the owner's word.
- **Tests.** `tests/workbench/settingToggles.test.ts` for the claim; the pinned counts in `defaultCommands.test.ts` and `keyboardGroups.test.ts` move by one.

## P9.3-T40 and T41: The Pierre file icons, and file icons in tabs

The owner asked for the file icons of T3 Code in the sidebar and for the same icon before the name on a tab, switchable, on by default. Settled with the owner in a grill before any code; the choices are in `ISA.md` (2026-12-15, T40) and D55.

**T40, Pierre icons.** Closes ISC-1321 to ISC-1324; refines ISC-576 and ISC-577.

- **Sprite.** `scripts/build-file-icons.mjs` takes the unpacked `@pierre/trees` package (not a dependency) and packs the symbols `fileIcons.ts` lists, with the T3 Code drawings of `scripts/file-icons-extra.svg` for the types Pierre lacks. Every symbol paints with `currentColor`.
- **Map.** `fileIcons.ts` starts from the Pierre and T3 Code name and extension tables; ids are Pierre tokens. Tables are `Map`s, so `a.constructor` is not an icon.
- **Colors.** `fileIconHue(id)` and `styles/fileIcons.css`: 13 hues, each a `light-dark()` token, read from the `color-scheme` of the theme. Monochrome keeps its grayscale filter.
- **Folders.** The tree shows a folder as its chevron alone, as T3 Code does; a file's icon sits in the chevron's 16 px column. `FolderIcon.vue` (Pierre's `folder`, in the text color) is for Ctrl+P only.
- **Licences.** `public/file-icons-LICENSE.txt` names Pierre (Apache-2.0 package, MIT artwork), T3 Code (MIT), Lucide (ISC) and Simple Icons (CC0).

**T41, Tab icons.** Closes ISC-1325 to ISC-1328. `ui.tabFileIcons` (switch, on, Appearance, Interface, after Zoom, "Show file icons in tabs"). `TabStripItem.vue` draws a `FileIcon` before the label for a markdown, text or image tab and none for Settings or the Theme preview; the pin, dot, link icon and close button are untouched.

## P9.3-T42 and T43: The rule on the caret line, and the height of a changed row

Two owner findings, settled in a grill before any code.

**T42, rule source.** Closes ISC-1329, ISC-1330; refines ISC-56.

- **Cause.** `livePreview/scan.ts` (`HorizontalRule`) pushes the `cm-md-hr` line class for every rule and hides the text only when the selection does not touch the line, so the caret line has both the source and the line.
- **Fix.** A touched rule line gets a second class, `cm-md-hr-source` (a name next to `classes.rule`), instead of `cm-md-hr`, and its text stays. Touch is the same `touched(selection, line.from, line.to)` as now: caret at either end or a selection across it.
- **No jump.** `cm-md-hr` has a 1px bottom border; `cm-md-hr-source` has the same border, transparent, so the line below does not move by 1px when the caret comes and goes. Both in `livePreview/theme.ts`, whose comment ("its `---` shows over it") is corrected.
- **Tests.** `tests/editor/rules.test.ts`: the caret line has the source class and no rule class, for `---`, `***`, `___`, `- - -`; the rest still have the rule class and hidden text. Mutation: put the rule class back on the caret line, and the test must fail.
- **Look at, not assume.** Setext underlines, frontmatter fences and rules inside lists or block quotes (the line class and the quote prefix) are not changed; check them in the browser.

**T43, row height.** Closes ISC-1331 to ISC-1333.

- **Cause.** In `SettingRow.vue` the label line is `text-sm` (20px line) and the reset button is `icon-xs` (`size-6`, 24px), so a changed row is about 4px taller in all three layouts (grid, stacked, inline).
- **Fix.** The button keeps `size-6` and gets `-my-0.5` (the 4px taken back), so the click target stays 24px; the label line is `items-center`, so nothing else moves. Same classes in all layouts since the header line is shared.
- **Other reset icons.** Measure `FontPresetList.vue` and `ThemeColors.vue` (both `icon-xs`) before and after in the browser; fix a shift there in the same task with its own test (ISC-1333).
- **Tests.** jsdom has no layout, so the new `settingRowHeight.test.ts` pins the classes in the three layouts (margin on the button, the label line the same in both states), and `themeColors.test.ts` the theme color Reset. The height itself is read in `pnpm dev` with `getBoundingClientRect()` before and after (ISC-1332).

## P9.3-T44 and T45: The Markdown view switcher

The view button (`ViewToggle.vue`) toggles live and reading only; source is reached by Ctrl+E and the palette. Settled with the owner in a grill (D57).

**T44, three-view model.** Closes ISC-1334 to ISC-1338; refines ISC-1122, ISC-1125.

- **Current view.** A helper in `viewMode.ts` gives the switcher's view: `tabView`, except a renderable tab that is not rendered counts as `source` (ISC-1337). Its live icon renders the tab, the same path as `toggleRenderedTab`.
- **Pick.** `pickView(tabId, view)`: the current view does nothing; reading goes through `toggleReading`, so Ctrl+R still knows the view to go back to; live or source from any view is set directly with `showTabView` (live on an unrendered large tab renders it first, source on one keeps it plain).
- **Ctrl+click.** `otherView` goes; `openOtherView(tabId, view)` and `openLinkedView(tabId, view)` take the target. Unlinked: new pane to the right in that view, linked (as now). Linked: `showTabView` on the partner, then select and focus it (ISC-1335). On the current view: show the partner if any (ISC-1336).
- **Keys unchanged.** `toggleReading`, `toggleRaw`, `toggleRenderedTab` keep their behaviour; `viewMode.test.ts` pins all four start states (ISC-1338).
- **Tests.** `tabLinks.test.ts`, `largeRender.test.ts`, new `viewSwitcher.test.ts` for the helper and pick logic.

**T45, the switcher.** Closes ISC-1339 to ISC-1344; refines ISC-1117, ISC-1118, ISC-1144, ISC-1145.

- **Setting.** `ui.markdownViewSwitcher: 'tabStrip' | 'floating'`, default `tabStrip`, in `settingsFile.ts` and `features/settings/rows.ts`: group Interface, after Show file icons in tabs, label "Markdown view switcher", a ChoiceGroup with Tab strip / Floating.
- **One component.** `ViewSwitcher.vue` replaces `ViewToggle.vue`, with a `variant` prop. Icons: CodeXml (source), Pencil (live), Glasses (reading), in that order: source is always the first (owner, after T45).
- **Tab strip.** `TabStrip.vue` draws it before `+` and `∨` for its pane's active tab when that tab is Markdown, then a subtle vertical separator (a border token). Buttons `size-6`, icons `size-4`, no background, border or hover background; the current one `text-primary` with `aria-pressed`, the others `text-tab-foreground` that brighten on hover. `EditorHost.vue` draws nothing in this mode.
- **Floating.** `EditorHost.vue` keeps today's place (the offset over the minimap's left edge). A rounded control with the toggle-group radius, `bg-tabstrip`, a border, the current icon only; on hover or `focus-within` it shows the other two with separators, growing to the left (anchored right) in a short width/opacity transition, none under `prefers-reduced-motion`. Keyboard: Tab reaches it and focus expands it.
- **Hints.** HoverHint per icon: line 1 the view name, or `Current view: <name>`; line 2 the key that reaches it in one press, read from the current bindings of `view.toggleReadingView` and `view.toggleRawSource`: reading Ctrl+R, source Ctrl+E, live Ctrl+R when reading came from live, Ctrl+E from source, none when reading came from source; line 3 `Ctrl+click to open to the right`. No `title` attribute (the scan test).
- **Tests.** `viewSwitcher.test.ts` (both variants, the hint table, aria), `tabStrip.test.ts` (place, separator, none for other tabs and empty panes), `settingsView.test.ts`. The old `viewToggle.test.ts` is rewritten for the floating variant.
- **Real browser.** `pnpm dev` on a port other than 1420: two panes, a light and a dark theme, both settings, hover, Ctrl+click (ISC-1343); then the owner's look in the real window (ISC-1344). Update the view-button paragraph of `architecture.md`.

## P9.3-T46 and T47: Switcher look and a slow reveal

**T46.** Closes ISC-1345; refines ISC-1144, ISC-1340. `ViewSwitcher.vue`: the current icon `text-tab-foreground`, the others `text-tab-foreground/50 hover:text-foreground`; separators `bg-tab-separator` (strip) and `border-tab-separator` (pill); the pill `border-handle`. `TabStrip.vue`: `+` and `∨` lose `hover:bg-accent` and `data-[state=open]:bg-accent`. Tests in `tabStrip.test.ts` and `viewSwitcher.test.ts`.

**T47.** Closes ISC-1346. `workbench/autoReveal.ts`: the watcher waits `AUTO_REVEAL_DELAY_MS` (100) for the next change; `startAutoReveal(delayMs)` takes 0 to reveal at once. Tests in `autoReveal.test.ts`. See D58.

## P9.3-T48 to T53: The menu bar

The app menu (`TitleBarMenu.vue`, a dropdown from the hamburger) has 28 entries and 7 separators and fills a full HD laptop screen, yet holds less than half the commands. Settled with the owner in a grill (D59): a horizontal menu bar of eight menus, WebStorm-style in the title bar by default, Sublime-style as a row with a setting.

**T48, Edit commands.** Closes ISC-1347 to ISC-1350; ISC-1351 is the owner's.

- **Group.** `COMMAND_GROUPS` gains `Edit` after `File`; the Keyboard page shows it there.
- **Commands.** `edit.undo` (Mod+Z), `edit.redo` (Mod+Y, the key `sync.ts` and CM6 use on Windows today), `edit.cut` (Mod+X), `edit.copy` (Mod+C), `edit.paste` (Mod+V), `edit.selectAll` (Mod+A). Each acts on the active tab's editor (the one that last had focus, since a menu click moves the focus). Undo and Redo go through the follower link (`link.undo()`, `link.redo()` in `sync.ts`), so linked tabs share one history as with the keys. Enabled with an active editor tab; Undo and Redo also by the document's undo and redo depth.
- **Keys stay native (owner, D59).** The six keys keep going to the editor's keymap and the browser's `copy`, `cut` and `paste` events: `editor/paste.ts` handles pasted images and text there, and `readingView.ts` and `imageSelect.ts` write the clipboard in `copy`. The registry shows the keys as labels but does not take them, so the commands run only from the menu and the palette, the Keyboard page lists the six with fixed keys, and a text box keeps its own Ctrl+V.
- **Spike first: paste.** `navigator.clipboard.readText` in WebView2 may prompt or be refused; if it is, paste reads the clipboard through a Rust command (`clipboard_read_text`, behind the platform trait). The spike records which one and why in decisions. Pasted text goes through the same code as a Ctrl+V of text in `paste.ts` (line-endings field updated, byte-exact rules unchanged). An image on the clipboard is out of scope for the command; Ctrl+V still pastes it.
- **Tests.** `tests/workbench/editCommands.test.ts` (registry, enabled state, each command on a mounted editor, keys in a text box), `keyboardGroups.test.ts`. Real window: Paste from the palette on CRLF and Unicode text matches Ctrl+V byte for byte (ISC-1350).

**T49, Help commands.** Closes ISC-1352 to ISC-1354; ISC-1355 is the owner's.

- **Group.** `COMMAND_GROUPS` gains `Help`, last.
- **Keyboard Shortcuts** (`help.keyboardShortcuts`): opens the Settings tab at the Keyboard category, the same path as a click on that category.
- **Open Config Folder** (`help.openConfigFolder`): shows the folder of `settings.json` in Explorer through the host call the theme card's Show in folder uses.
- **About Flitmark** (`help.about`): a shadcn Dialog with the name, the version (Tauri app version through the host; the mock host gives the `package.json` version), the license name, and a GitHub link opened in the default browser through the host. Only that fixed URL is opened; no Markdown content reaches the call. Escape and Close shut it and the focus goes back.
- **Tests.** `tests/features/helpCommands.test.ts`; `pnpm dev` screenshot of the dialog in a dark and a light theme (ISC-1354).

**T50, menu model.** Closes ISC-1356 to ISC-1360.

- **The tree.** `menuEntries.ts` becomes `menuModel.ts`: `MENU_BAR` is a list of eight menus, each `{ label, mnemonic, items }`, items as today (command id, `'-'`, a submenu). The layout is D59's table. Open Recent is built as now; Rendering is a static submenu.
- **Coverage.** `MENU_EXCEPTIONS = [app.openMenu, tabs.cycle, tabs.cycleBack]`, each with a comment. A test lists every registered command and fails when one is in no menu and not an exception, in two menus, or when a layout id names no command.
- **Titles.** `Command` gains an optional `menuTitle`; the menu shows it, else `title`. Toggles get a `menuTitle` without "Toggle" ("Word Wrap", "Minimap", "Math"), and the item a checkmark from `commandState` instead of On/Off. The palette keeps `title` and On/Off.
- **Mnemonics.** Top level F, E, i (Find), V, G, o (Format), T, H. Items: the first letter of the label not taken in its dropdown, unless the layout overrides it (Save S, Save As A, Exit x, Paste P, Copy C). The letter must be in the label. A test checks uniqueness per dropdown and per bar.
- **Live.** Labels, shortcuts, enabled and checked state are read from the registry when the menu opens and on rebind (ISC-411).
- **Tests.** `tests/shell/menuModel.test.ts` replaces `menuEntries.test.ts`; `recent.test.ts`, `devtools.test.ts`, `settingToggles.test.ts`, `readingToggle.test.ts`, `keybindings.test.ts` move to the new model.

**T51, compact bar.** Closes ISC-1361 to ISC-1367; ISC-1368 is the owner's.

- **Component.** shadcn-vue Menubar (Reka `MenubarRoot`), added with `pnpm dlx shadcn-vue@latest add menubar` (never `init`), with its `ts-nocheck` line and reason. Check the generated classes against the dropdown's tokens and the `text-[length:...]` rule in AGENTS.md.
- **Swap.** `MenuBar.vue` draws the eight menus. In compact mode the title bar shows the hamburger; a click or Ctrl+. hides the sidebar button and the file name and shows the bar in their place, with File open. The gear and the window controls stay. The hamburger stays at the left, pressed, and a click on it closes the bar.
- **Closing.** Escape at the top level, a pick, a click outside, or the window losing focus closes the menu and the bar; the title bar comes back as it was. Focus goes back by `menuState.ts`'s rules (ISC-1041). After a pick by mouse the focus goes where the command puts it, or else to the active editor, never to the hidden hamburger (the dropdown today gives it back to its trigger).
- **Keys.** Left and Right move between menus and wrap; Up, Down, Enter, Right into a submenu, Left out of it. Once a menu is open, hovering another name opens it. Mnemonic letters are underlined whenever the bar is shown; a letter picks the item in the open dropdown. Alt+F, Alt+E, Alt+I, Alt+V, Alt+G, Alt+O, Alt+T, Alt+H reveal the bar with that menu open; other Alt+letter presses stay with the page. A lone Alt does nothing. The handler requires no Ctrl and no Meta: AltGr arrives as Ctrl+Alt on Romanian and Hungarian layouts, and Ctrl+Alt+letter must keep typing its character. Reka's typeahead in menu content (a letter moves to the first matching item) conflicts with item mnemonics; turn it off or route it to the mnemonic (look up the option in the Reka docs during T51).
- **Items.** A checkmark column for toggles, the label with its underlined letter, the shortcut right-aligned (the existing `menuShortcutAlign` baseline rule), disabled items muted, a hint on recent items as today.
- **Removed.** The dropdown in `TitleBarMenu.vue` and the On/Off column; `buildMenuEntries` callers move to the model.
- **Tests.** `tests/shell/menuBar.test.ts` (swap, close paths, keys, hover switch, mnemonics, Alt+letter, checkmarks), `titleBar.test.ts`, `menuShortcutAlign.test.ts`. Real browser: `pnpm dev` on a port other than 1420, both themes, every menu and both submenus (ISC-1367).

**T52, visible row.** Closes ISC-1369 to ISC-1371; ISC-1372 is the owner's.

- **Setting.** `ui.menuBar: 'compact' | 'visible'`, default `compact`, in `settingsFile.ts` and `features/settings/rows.ts`: group Interface, label "Menu bar", a ChoiceGroup with Compact / Always visible. Applied live.
- **Row.** In `visible` mode `AppShell.vue` draws `MenuBar.vue` as a row under the title bar, across the full window width, above the sidebar and the panes, at a height token (`--spacing-menubar`). The hamburger is gone and the title bar keeps the sidebar button and the file name. Ctrl+. and Alt+letters open a menu in the row; Escape closes the menu and the row stays.
- **Tests.** `menuBar.test.ts`, `settingsView.test.ts`, `settingsFile.test.ts`; `pnpm dev` screenshots in both modes (ISC-1371).

**T53, overflow.** Closes ISC-1373 to ISC-1375; ISC-1376 is the owner's.

- **Fit.** A `ResizeObserver` measures the bar; menus from the right that do not fit move into a trailing `…` menu, which lists them as submenus in bar order. Widths are measured once per font and zoom change, so a resize does not lay the bar out twice.
- **Keys.** Alt+letter of a folded menu opens `…` with that submenu open; Left and Right treat `…` as one menu.
- **Narrowest window.** At 480 px wide in compact mode the gear and the window controls stay whole and at least File and `…` show.
- **Tests.** `menuBar.test.ts` with a stubbed width; `pnpm dev` and the real window at 480 px in both modes (ISC-1375).

**Docs.** Update the title bar and menu paragraphs of `architecture.md` in T51 and T52.

## P9.3-T54 to T62: Polish after the menu bar

Settled with the owner in a grill (2026-12-16) after their walk through the menu bar. Claims are F21 in the ISA (ISC-1377 to ISC-1397).

**T54, Keyboard texts.** `KeyboardPanel.vue` shows "Fixed: the editor handles this key itself." for the six native keys. Each gets its own sentence beside "Fixed" (what the action does, what it acts on, who owns the key), kept next to the command as `Command.nativeKeyNote` so the registry stays the one source.

**T55, recent hints.** `splitPath` and the tooltip in `MenuItems.vue` join with `/`, so `D:\develop/obsidian-vault` shows two separators. The folder and name are joined with the OS separator (`\` on Windows). One helper, tested for both platforms.

**T56, no animation.** Remove `animate-in`, `fade-in-0`, `zoom-in-95`, `slide-in-from-*`, `duration-100` and the exit twins from `MenubarContent.vue` and `MenubarSubContent.vue` only. Context menus, dropdowns, selects and dialogs keep theirs. Real window: a rAF sampler across File to Edit to View, no frame with zero or two contents.

**T57, menu colors.** The visible row takes `bg-popover` (the dropdown's color); the compact bar stays on the title bar's color. Sepia's `--popover` moves from `#fffaf0` to about `#faf2dd`, between `--background` (`#fdf6e3`) and `--sidebar` (`#f7eed7`), for every popover surface in Sepia (dialogs, selects, tooltips, menus); other themes and `--card` stay. `tests/styles/themes.test.ts` keeps the contrast floors.

**T58, maximized strips.** While a pane is maximized, the other panes show no view switcher, in the tab strip or floating. `TabStrip.vue` and the pane's floating control read the layout's `maximized` and the pane id.

**T59, licenses data.** `scripts/build-licenses.mjs` merges `pnpm licenses list --prod --json`, `cargo metadata` for the release build's crates and `scripts/licenses-extra.csv` (fonts and icon sets, with their license addresses) into `src/features/licenses/licenses.csv`: `software,version,license,software_url,license_url`, sorted by name (case-insensitive) then version. A license address is its SPDX page when the license has an SPDX id, else the manual address. A project skill `.claude/skills/update-licenses/SKILL.md` says when to run the script, how to fill a missing field, and what to check. The Rust side embeds the CSV (`include_str!`) so T60 can check an address against it.

**T60, open a listed address.** A Rust command `open_license_link(url)` opens an `https` address in the default browser only if the exact text is a `software_url` or `license_url` in the embedded CSV; everything else rejects with `not-allowed`. The host trait and the mock gain `openLicenseLink`.

**T61, Licenses dialog.** A shadcn Dialog with a two-column table (Software with version, License), alphabetical in the CSV's order, no cell borders, rows virtualized with `useVirtualList` from `@vueuse/core` (fixed row height, one-line names with an ellipsis and a tooltip). A name and a license are links that call `openLicenseLink`. Escape closes it.

**T62, About.** The dialog gets a two-column layout: the app icon (`src-tauri/icons/icon.png`, copied under `src/assets`) on the left, the name, description, version, license, "Powered by open-source software" and the GitHub address as a text link on the right. "open-source software" opens the Licenses dialog; Escape there brings About back.

## P9.3-T63 to T67: Glow-inspired Markdown source view

Settled with the owner in a brainstorm and `/grill-me` interview (2026-12-17, D73). Claims are F22 in the ISA (ISC-1401 to ISC-1419). Scope is strictly Source view (`.cm-source-mode`, Markdown parser active); Live Preview, Reading view and Theme Preview stay unchanged.

**T63, theme tokens and core Glow-style Source highlighting.** Closes ISC-1401 to ISC-1407.

- **Tokens.** Add `source` (`Markdown source`) to `THEME_GROUPS` in `src/lib/themeTokens.ts` with 11 tokens, map all 11 in `@theme inline` (`src/styles/tokens.css`), document each in `src/lib/themeTokenUsage.ts`, add contrast floors in `CONTRAST_PAIRS` (`>= 4.5` on `background`, `source-code` `>= 4.5` on `source-code-background`, `source-strikethrough` and `source-marker` `>= 3`), and declare all 11 in all 7 built-in themes (`dark`, `light`, `onyx`, `monochrome`, `sepia`, `fjord`, `moss`) using `var(--syntax-*)` aliases in the Glow Default-style mapping:
  - `--source-heading: var(--syntax-function)`
  - `--source-strong: var(--syntax-number)`
  - `--source-emphasis: var(--syntax-keyword)`
  - `--source-strikethrough: var(--syntax-comment)`
  - `--source-code: var(--syntax-string)`
  - `--source-code-background: var(--syntax-code-background)`
  - `--source-link-text: var(--syntax-type)`
  - `--source-link-url: var(--syntax-link)`
  - `--source-list-marker: var(--syntax-number)`
  - `--source-quote: var(--syntax-quote)`
  - `--source-marker: var(--syntax-marker)`
  Shipping tokens and the highlighter that reads all 11 together keeps `tests/styles/tokenUse.test.ts` green at the task boundary. Existing user themes inherit omitted `source-*` tokens from their base built-in palette automatically.
- **Tagging and Source highlight layer.** Add `src/editor/sourceHighlight.ts` and extend `markdownSupport()` (`src/editor/markdownSupport.ts`) with custom Lezer `Tag.define()` / `styleTags` so Source mode distinguishes `ListMark` + `TaskMarker`, `QuoteMark`, `InlineCode`, `Link`/`Image` text vs `URL`/`Autolink`, and dimmed delimiters (`HeaderMark`, `EmphasisMark`, `StrikethroughMark`, `LinkMark`, `CodeMark`, `HorizontalRule`). Mount the Source-only `HighlightStyle` + base theme inside `previewMode.ts`'s Source (`off`) compartment so Live Preview, Reading view and plain-source code tabs never receive `--source-*` rules.
- **Rules.** Uniform monospace size across H1–H6 (`--source-heading`, bold); bold (`--source-strong`, bold); italic (`--source-emphasis`, italic); strikethrough (`--source-strikethrough`, line-through); inline code (`--source-code` on `--source-code-background`, no border or horizontal padding so monospace columns stay aligned); fenced code flat background with `--syntax-*` language highlighting and dimmed fences; links and images split `--source-link-text` and underlined `--source-link-url`; list/task markers `--source-list-marker`; blockquotes `--source-quote` italic; inline/structural delimiters `--source-marker`; inner inline styles win when nested inside headings or blockquotes while keeping heading bold weight.
- **Tests.** `tests/editor/sourceHighlight.test.ts`, `tests/styles/themes.test.ts`, `tests/styles/monochrome.test.ts`, `tests/styles/tokenUse.test.ts`, `tests/lib/themeTokenUsage.test.ts`, `tests/features/themes.test.ts`.

**T64, secondary Markdown constructs in Source view.** Closes ISC-1408 to ISC-1411 (after T63).

- **Tables.** `TableHeader` uses `--source-heading` bold; pipes and `TableDelimiter` use `--source-marker` on a flat background.
- **Math.** Add style tags for `InlineMath` / `MathBlock` (`--source-code`) and `InlineMathMark` / `MathMark` (`--source-marker`) in `src/editor/mathParser.ts` + `sourceHighlight.ts`.
- **HTML.** Inline HTML tags, block HTML and comments reuse existing code `--syntax-*` tokens in Source view.
- **YAML frontmatter.** Reuse `frontmatterEnd(doc)` (`src/editor/livePreview/frontmatter.ts`) in a lightweight Source-mode `ViewPlugin` decorator so lines inside a valid opening `---\n...\n---` block render quietly in `--source-marker` (normal weight/style) instead of Lezer's false Setext-heading highlight.
- **Tests.** Expand `tests/editor/sourceHighlight.test.ts` with table, math, HTML and YAML frontmatter cases (including unclosed `---` that is not frontmatter).

**T65, `editor.coloredMarkdownSource` setting and live toggle.** Closes ISC-1412 to ISC-1414 (after T64).

- **Setting.** Add `editor.coloredMarkdownSource: boolean` (default `true`) to `src/lib/settings.ts`, `src/lib/settingsFile.ts`, and `src/features/settings/rows.ts` (Editor category, switch labeled `"Colored Markdown source"`).
- **Live switch.** Wire a `createViewSwitch` in `src/editor/sourceHighlight.ts` + `refreshSourceHighlight()` from `src/features/settings/store.ts` so toggling updates all open Markdown Source tabs live without disturbing caret, selection or undo history. When off, Source view falls back to the existing minimal monochrome `tokenHighlight` rules.
- **Large files.** Tabs above the size cutoff (`parser: false`) remain plain text regardless of the setting and receive the configured Source highlighting once parsing is enabled.
- **Tests.** `tests/lib/settingsFile.test.ts`, `tests/features/settingsView.test.ts`, `tests/editor/sourceHighlight.test.ts`.

**T66, minimap sync.** Closes ISC-1415 and ISC-1416 (after T65).

- **Highlighter.** Export `sourceTokenClasses` from `src/editor/sourceHighlight.ts` (matching the Source highlight rules, including quiet frontmatter).
- **Minimap wiring.** In `src/editor/minimap.ts`, use `sourceTokenClasses` when `!drawsPreview(state)`, the Markdown parser is active, and `settings.editor.coloredMarkdownSource` is `true`; keep `tokenClasses` for plain-source code files and when the setting is off, and keep `minimapPreview.ts` for Live Preview. Repaint open Source minimaps live when `editor.coloredMarkdownSource` changes.
- **Tests.** `tests/editor/minimap.test.ts`.

**T67, Theme Editor check, visual verification, docs and owner review.** Closes ISC-1417 and ISC-1418; ISC-1419 is the owner's (after T66).

- **Theme Editor.** Verify `ThemeSheet.vue` / `ThemeColors.vue` displays the `Markdown source` group with all 11 tokens, hover usage hints, filter match and live updates to open Source tabs and minimaps (`tests/features/themeColors.test.ts`, `tests/features/themeSheet.test.ts`).
- **Browser verification.** `pnpm dev` (mock host) screenshots of Source view in Dark, Light, Sepia and Monochrome covering every construct and nested formatting, plus Live Preview and Reading view confirming zero bleed, and `editor.coloredMarkdownSource: false`.
- **Docs.** Update `ai-docs/architecture/architecture.md` for Source-mode highlighting and the `Markdown source` token group.
- **Owner review.** Real-window verification (ISC-1419).

**T68, follow-up fixes from owner verification.** Closes ISC-1420 to ISC-1423; refines ISC-877, ISC-880, ISC-1337, ISC-1401, ISC-1413, ISC-1414, ISC-1415 (after T67, D74).

- **Large files (>10 MB) keep parser once rendered (ISC-1420).** In `src/workbench/viewMode.ts` (`applyView`, `toggleRenderedTab`, `switcherView`, `toggleReading`) and `src/workbench/paneEditor.ts` (`#applyMode`): opening a >10 MB file still starts fast and unparsed (`rendered: false`, amber strip, switcher shows `source`); once rendered (`rendered: true`), switching to Source (via `Ctrl+E` or the switcher) keeps `rendered: true` and sets `view: 'source'`, hiding the amber strip and showing full colored Source view; switching back to Live/Reading is immediate. Update `PaneEditor.#applyMode()` so `preview = view !== 'source'` (no `|| rendered` override forcing Live Preview when `view === 'source'`). Update `tests/documents/largeRender.test.ts`, `tests/workbench/viewSwitcher.test.ts` and `tests/editor/sourceHighlight.test.ts`.
- **Uncolored Source suppresses fenced code colors (ISC-1421).** When `editor.coloredMarkdownSource` is `false`, Markdown Source view must not paint multi-line fenced code blocks (or HTML tags / task markers) with `--syntax-*` colors. Move `syntaxHighlighting(tokenHighlight)` for Markdown states so Live Preview/Reading always run `tokenHighlight`, colored Source runs `tokenHighlight` + `sourceHighlight`, and uncolored Source runs only a minimal monochrome Markdown `HighlightStyle` (weights/italics/strikethrough/dim markers/quotes, zero `--syntax-*` code/keyword/string/number/function/type/atom colors). Match the Source minimap (`minimap.ts`) when `coloredMarkdownSource` is off. Live Preview, Reading view and standalone code files (`sourceLanguage.ts`) keep full `--syntax-*` highlighting.
- **Distinct link text vs URL hues (ISC-1422).** In `dark.css`, `onyx.css`, `fjord.css` and `moss.css` set `--source-link-text: oklch(0.79 0.12 355)` (rose/coral), and in `light.css` set `--source-link-text: oklch(0.48 0.14 355)`, putting link labels >= 90 degrees away from blue/teal `--source-link-url` in OKLCH while passing `>= 4.5` contrast on `--background`. Keep Sepia's teal/brown pair and Monochrome's chroma-0 grayscale. Add a hue-separation assertion in `tests/styles/themes.test.ts`.
- **Theme Sheet group description (ISC-1423).** Add optional `description` to `THEME_GROUPS` (`src/lib/themeTokens.ts`) with a short sentence on `source` (`Markdown source`) stating the colors apply only to Markdown Source view and not to Live Preview or Reading view. Render it directly under `<SubGroupHeading>` in `src/features/themes/ThemeColors.vue` in `text-xs text-muted-foreground`. Test in `tests/features/themeColors.test.ts` and `tests/features/themeSheet.test.ts`.

## P9.3-T69 to T75: Workbench & search polish

Settled with the owner in a grill (2026-12-17, D75). Claims are F23 in the ISA (ISC-1424 to ISC-1443). Sticky headings font sizing was skipped per owner (code font/size is intentional).

**T69, distinct in-file find match colors.** Closes ISC-1424, ISC-1425.

- **Tokens.** Mute `--find-match` across all 7 built-in themes (`dark`, `light`, `sepia`, `monochrome`, `onyx`, `fjord`, `moss`) — substantially lower alpha / softer tint than `--find-match-active` — so the current match clearly pops while non-current matches stay legible in the editor and `SearchPanel.vue` (`bg-find-match`).
- **Tests.** Separation assertion in `tests/styles/themes.test.ts`; `pnpm dev` screenshots in Dark and Light (ISC-1425).

**T70, folder search respects selected sidebar folder/root.** Closes ISC-1426 to ISC-1428 (after T69).

- **Scope resolution.** When opening Search (`showSearch()` / `Ctrl+Shift+F`, or switching to Search from the activity strip), inspect `src/features/tree/store.ts` selection:
  - Folder row explicitly selected → `includeForFolder(path, root, roots, same)` and open `filtersOpen` if non-empty.
  - File row selected → `includeForFolder(root, root, roots, same)` (`''` for single-root, `./RootName` for multi-root) and open `filtersOpen` if non-empty.
  - Nothing selected → `include = ''` (all roots).
- **Tests.** `tests/features/searchStore.test.ts` covering folder selected, file selected (1 root and 2+ roots), and no selection.

**T71, vertical activity strip and single-title sidebar heading.** Closes ISC-1429 to ISC-1433; refines ISC-636 (after T70).

- **Activity strip.** New `src/shell/ActivityBar.vue` mounted on the left edge of `AppShell.vue`, always visible even when `sidebarVisible` is `false`. Icon-only buttons for `Folders`, `Search`, `Outline`, and a temporary `References` icon while `referencesState !== null`. Each button wraps `<HoverHint side="right">` with its panel name (no native `title`). Clicking an inactive icon opens/switches to that panel; clicking the active icon while open collapses the sidebar. Keep the existing titlebar sidebar toggle button (`TitleBar.vue`).
- **Sidebar heading.** Replace the horizontal tab strip in `SidebarFrame.vue` with a single-title header showing the active panel's name (`Folders` / `Search` / `Outline` / `References` + close `×` on References), reserving the right side for future heading actions. Update `sidebarMinimum` / `SidebarFrame.vue` measurement (ISC-636).
- **Docs & tests.** Update `ai-docs/architecture/architecture.md` for the activity strip. `tests/shell/activityBar.test.ts`, `tests/shell/sidebarFrame.test.ts`, `tests/shell/titleBar.test.ts`; `pnpm dev` screenshots open and collapsed in Dark and Light (ISC-1433).

**T72, directional shortcuts to move active tab to existing or new pane.** Closes ISC-1434 to ISC-1437 (after T71).

- **Spatial lookup.** Add `adjacentPane(layout, paneId, direction)` in `src/workbench/splitTree.ts` computing normalized `[x, y, w, h]` rects from the split tree to find the nearest neighboring pane in `left | right | up | down`.
- **Store action.** Add `moveActiveTab(direction)` in `src/workbench/store.ts`:
  - Adjacent pane exists → `moveTab` into it, active and focused.
  - No adjacent pane and `tabs.length > 1` → `moveTabToEdge` on that edge, active and focused.
  - No adjacent pane and `tabs.length === 1` → no-op.
- **Commands & menu.** Register 4 rebindable commands (`Move Tab Left/Right/Up/Down`) in `src/workbench/defaultCommands.ts` with `Mod+Alt+ArrowLeft/Right/Up/Down`, and add them to `View` in `src/shell/menuModel.ts`.
- **Tests.** `tests/workbench/moveTabDirection.test.ts`, `tests/workbench/defaultCommands.test.ts`, `tests/shell/menuModel.test.ts`.

**T73, Escape in editor closes Find/Replace bar.** Closes ISC-1438, ISC-1439 (after T72).

- **Handler.** Handle `Escape` when focus is inside an editor pane whose Find/Replace bar is open: close the bar (`closeFind(paneId)`) and keep focus in the editor. Place precedence below transient editor states (Ctrl+Tab cycle, active drag, multi-selection collapse, selected image/diagram, diagram source editing) and above `Prec.low` folder-search mark dismissal.
- **Tests.** `tests/workbench/findEscape.test.ts` covering plain editor Escape and layered precedence.

**T74, Settings Preset Preview respects font overrides and density.** Closes ISC-1440, ISC-1441; refines ISC-1211 (after T73).

- **Wiring.** Update `src/features/settings/PresetSpecimen.vue` and `src/features/settings/FontPresetList.vue` so the active preset preview resolves effective metrics via `resolveFontMetrics(settings.fonts, props.preset).effective` (which applies `fonts.size`, `fonts.codeSize`, `fonts.lineHeight`, `fonts.codeLineHeight`, `fonts.headingScale` overrides first and Comfort/Compact `density` after) and font stacks via `familyStack` / `inlineCodeScaleFor`, updating live to match `documentFontVariables`.
- **Tests.** `tests/features/presetPreview.test.ts` (including combined override + Compact/Comfort checks); `pnpm dev` screenshot with overridden body size and Compact toggled (ISC-1441).

**T75, Theme Sheet keeps color filter after color picker closes.** Closes ISC-1442; ISC-1443 is the owner's (after T74).

- **Fix.** Reproduce why `filter` in `src/features/themes/ThemeSheet.vue` clears when picking a color and closing `ColorPicker.vue` (e.g., transient `user === null` / sheet watch reset or remount during `flushThemeColors()` / `rebuild()`), and keep `filter` intact across color picks while still clearing it when the sheet closes or switches edit/draft mode.
- **Tests.** Regression test in `tests/features/themeSheet.test.ts`; owner real-window review (ISC-1443).

## P9.3-T76 to T77: ActivityBar & inactive pane polish

Settled with the owner in a grill (2026-12-18, D76). Claims are F24 in the ISA (ISC-1444 to ISC-1450). Neither task adds new theme tokens.

**T76, ActivityBar visual polish.** Closes ISC-1444 to ISC-1446; refines ISC-1433 (after T75).

- **Styling.** In `src/shell/ActivityBar.vue`:
  - Remove the left vertical primary bar (`before:bg-primary` and its `before:*` classes) and drop its exemption in `tests/styles/colorPairs.test.ts`.
  - Active state (`sidebarVisible && sidebarPanel === id`): `bg-sidebar-accent text-sidebar-accent-foreground` with Lucide `:stroke-width="2"` (`text-foreground` would break the fill/text pair rule, ISC-534).
  - Inactive state (or collapsed sidebar): `text-muted-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground` with Lucide `:stroke-width="1.75"`.
- **Tests.** `tests/shell/activityBar.test.ts`, `tests/styles/colorPairs.test.ts`, `tests/styles/themes.test.ts`; `pnpm dev` screenshots in Dark and Light (ISC-1446).

**T77, subtle inactive pane background distinction.** Closes ISC-1447 to ISC-1449; ISC-1450 is the owner's (after T76).

- **Surface derivation.** No new theme tokens (`THEME_TOKEN_NAMES` unchanged). Derive the inactive pane background from existing tokens via `color-mix(in srgb, var(--background) 75%, var(--tabstrip))` (in OKLCH, Onyx would fade to `rgb(1, 1, 1)`, so the blend is in sRGB) — slightly lighter on Dark, Fjord, Moss, Onyx, and Monochrome; slightly shaded on Light and Sepia; works automatically on user themes.
- **Scoping (avoid cyclic CSS custom properties).** Do NOT redefine `--background` in terms of `var(--background)` on the pane (which would be cyclic/IACVT in CSS). Instead, apply the blended background via scoped CSS rules in a new `src/styles/panes.css` (imported from `main.ts`; `tokens.css` may hold no color function, `themes.test.ts`), each surface blending its own token (`--background`, `--gutter`, `--tab-active`) and the minimap and image footer included, targeting `[data-pane-id][data-active="false"]`, its active tab (`[role="tab"][aria-selected="true"]`), and its content surfaces (`.cm-editor`, `.cm-gutters`, and any `bg-background` pane-body surface such as `ImageView` / `SettingsView` / empty pane — without altering popovers, dialogs, `FindBar`, `LargeFileStrip`, or `PresetSpecimen`).
- **Active pane & text untouched.** The active pane (`data-active="true"`, including a lone pane) keeps `--background` and `--tab-active` unchanged; inactive panes keep `text-tab-active-foreground` and full editor text opacity unchanged.
- **Tests.** New `tests/workbench/inactivePane.test.ts` + `tests/styles/themes.test.ts`; `pnpm dev` screenshots of a two-pane split in Dark, Light, and Onyx (ISC-1449); owner real-window review (ISC-1450).

## P9.3-T78: Which pane has the focus, told three ways

Settled with the owner in a brainstorm (2026-12-18, D77), after they used T77. Claims are F25 in the ISA (ISC-1451 to ISC-1454; ISC-1452 dropped). No new theme tokens; everything is in `src/styles/panes.css`.

- **Stronger fade.** The blend goes from 25% to 50% toward `--tabstrip` for every theme (refines ISC-1447). It has to hold for user themes, so it stays a share of the theme's own gap between `--background` and `--tabstrip`, not a per-theme number.
- **Surfaces with their own step.** The sticky headings, inline code, table header, code block fill (`--box-background`) and diagram page fill (`--pele-bg`) blend their own token the same way, or at 50% they would sit on the wrong side of the faded page.
- **Quiet buttons.** `[data-pane-id][data-active='false'] [data-tab-actions]` has `opacity: 0.6`, `1` on hover (ISC-1451).
- **Lit tab (removed, 2026-12-19).** The owner did not like the ring or a glow in its place; ISC-1452 is dropped.
- **Tests.** `tests/workbench/inactivePane.test.ts`; `pnpm dev` screenshots in Dark, Light and Onyx (ISC-1453); owner real-window review (ISC-1454).

## P9.3-T79 to T82: Keyboard polish, shared Find bar, Full Screen / Zen modes, and minimap stroke consistency

Settled with the owner in a grill (2026-12-19, D78). Claims are F26 in the ISA (ISC-1455 to ISC-1467).

**T79, Keyboard settings polish.** Closes ISC-1455 to ISC-1457, ISC-1465 (after T78).

- **Restore short description.** In `src/features/settings/KeyboardPanel.vue`, restore `'Fixed: the editor handles this key itself.'` (reversing commit `2f51eae` / T54's inline `nativeKeyNote` wording).
- **Label tooltip & cursor.** Keep `nativeKeyNote` in `src/workbench/editCommands.ts` and render it in a delayed `HoverHint` tooltip on hovering the fixed Edit command label (matching `ThemeColors.vue`, wide enough for ~2–3 lines), with `cursor-default` on setting labels.
- **Steady recording hint.** Render `Esc cancels. Backspace removes the shortcut.` on a single line aligned to the right end below the shortcut button without changing row or section height.
- **Tests.** Update `tests/features/keyboardGroups.test.ts` and `tests/workbench/editCommands.test.ts`; `pnpm dev` screenshot (ISC-1465).

**T80, single shared Find/Replace bar below all panes.** Closes ISC-1458 to ISC-1460 (after T79).

- **Move `FindBar` to workbench level.** Render one `FindBar` below all split panes (Sublime Text style) targeting the active pane's tab instead of mounting one `FindBar` per pane.
- **Active pane only.** Apply `findEffect` highlights and status bar match count to the active pane's tab only; switching panes clears highlights from the previous tab and applies them to the newly active tab.
- **Reading view.** Hide or disable the Replace row when the active tab is in reading view.
- **Tests.** `tests/workbench/findBar.test.ts`.

**T81, Full Screen (`F11`) and Distraction Free / Zen mode (`Shift+F11`).** Closes ISC-1461 to ISC-1463 (after T80).

- **Platform fullscreen.** Add `setFullscreen` behind `src/platform/` (Tauri window API + browser mock).
- **Modes.**
  - `F11` (Full Screen): hides title bar; keeps menu bar if `ui.menuBar === 'visible'`; in Compact mode, `Alt+letter` menu shortcuts (`src/shell/menuState.ts`) still work and temporarily show the menu bar with the submenu open; keeps sidebar, activity bar, and status bar as-is.
  - `Shift+F11` (Zen / Distraction Free): hides title bar, menu bar, sidebar, activity bar, status bar, and all pane tab strips, leaving only active tab content areas and pane separators. Tab cycling and `Mod+Alt+Arrow` move-tab shortcuts keep working; Find bar stays manually toggled.
  - Direct switching between normal / Full Screen / Zen; `Escape` does not exit either mode.
- **Commands & menu.** Register both commands in the command registry/palette and View menu.
- **Tests.** `tests/workbench/windowModes.test.ts`, `tests/shell/menuState.test.ts`.

**T82, consistent minimap line thickness.** Closes ISC-1464, ISC-1466; ISC-1467 is the owner's (after T81).

- **Root cause.** `src/editor/minimap.ts` draws `block = Math.max(1, rowHeight - Math.max(1, Math.round(size.unit / 2)))` (`1px` at 1× DPI), while `src/editor/minimapPreview.ts` draws `glyph = Math.max(1, Math.round(read.lineHeight * GLYPH_SCALE * unit * GLYPH))` (`2px` at 1× DPI).
- **Fix.** Share one stroke-height helper using Source view's formula so Source, Edit, and Reading views all render matching `1px` lines at 1× DPI.
- **Tests.** `tests/editor/minimap.test.ts`, `tests/editor/minimapPreview.test.ts`; `pnpm dev` screenshot (ISC-1466); owner real-window review (ISC-1467).

**T83, minimap shade polish and flush left edge.** Closes ISC-1468 to ISC-1470; refines ISC-930, ISC-938 (after T82).

- **Hover/drag only + quick fade.** Remove `data-scrolling` and the editor wheel listener from `src/editor/minimapPointer.ts`. In `src/editor/minimap.ts`, show `.cm-md-minimap-shade` only on `:is([data-over], [data-dragging])` with `transition: opacity 120ms ease` and sharp corners (remove `borderRadius`).
- **More transparent shade.** Lower `--minimap-shade` alpha across all 7 built-in themes: `22%` on Dark/Fjord/Monochrome/Moss/Onyx, `15%` on Light, `16%` on Sepia.
- **No empty left strip.** Set `MINIMAP_PAD = 0` in `src/editor/minimapModel.ts` and remove `canvas.style.marginLeft` in `src/editor/minimap.ts` so the minimap draws flush from left to right.
- **Tests.** Update `tests/editor/minimapPointer.test.ts`, `tests/editor/minimap.test.ts`, and `tests/styles/minimapShade.test.ts`.

## P9.3-T84 to T85: Standalone SVG

Settled with the owner in a grill (2026-12-19, D80). Claims are F27 in the ISA (ISC-1471 to ISC-1483). No new setting and no new theme token.

**T84, draw a standalone SVG as a picture.** Closes ISC-1471 to ISC-1473, ISC-1475, ISC-1477 to ISC-1481; refines ISC-1074 (after T83).

- **Finding it.** In `blocks/scan.ts`, two parser shapes lead to one new `svg` block item: a top-level `Paragraph` that starts with `<svg` (an SVG with content on its first line is a paragraph to the parser, as in the reported note), and a top-level `HTMLBlock` that starts with it (`<svg …>` alone on its first line). The check for `<svg` comes first, so other paragraphs cost nothing more.
- **Reading it.** A new pure module, `blocks/svgModel.ts`: the inert `DOMParser` reads the text as HTML, as a browser would, so a missing `xmlns` is no problem. It is drawn only when the text ends with `</svg>` and the result is exactly one `<svg>` with nothing beside it. `XMLSerializer` writes it back as a standalone file. Limit 200,000 characters, its own constant: `MAX_HTML_BLOCK` is 20,000 and one reported chart is about 21,700. The result is cached by source text.
- **Drawing it.** A new `SvgBlockWidget` (`blocks/svgBlock.ts`, a `BlockWidget`) holds one `<img>` with a `data:image/svg+xml` address. `data:` rather than `blob:`, because there is no address to release. The alt text is the SVG's `<title>` or `aria-label`, else "SVG image".
- **No sanitizer.** The picture's isolation is the protection; nothing of the SVG is put in the page.
- **Content policy.** `data:` joins `img-src` in `csp` and `devCsp` in `tauri.conf.json`. `resolveImageAddress` goes on refusing `data:` in documents.
- **Size.** The stated width and height, or the viewBox size, capped at the column; a percent width follows the column. `estimatedHeight` comes from the same numbers, so scrolling does not jump. No resize handle.
- **Caret, press, reading view, switch.** The same as `HtmlBlockWidget`. An SVG that cannot be drawn shows its source, with no error box.
- **Minimap.** The HTML block's box and mark.
- **Tests.** New `tests/editor/svgBlock.test.ts`; `tests/editor/images.test.ts`, `tests/editor/htmlBlock.test.ts`, `tests/editor/minimapPreview.test.ts`.

**T85, light card, checks and docs.** Closes ISC-1474, ISC-1476, ISC-1482; ISC-1483 is the owner's (after T84).

- **Card.** A new `src/styles/svg.css`: `light-dark()` gives a light background in dark themes and none in light ones, so user themes follow their base. Its edge is a shadow spread, which takes no room (T85). The `<img>` gets `color-scheme: light`, so an SVG with its own dark-mode styles does not draw light text on the light card; check this in WebView2.
- **Fixture.** `tests/fixtures/svg-gallery.md`: two charts of our own in the shapes of the reported note (one-line, `width="100%"`, `#333` text, `currentColor`, clip paths), a several-line SVG, a hostile one and the cases that stay source. The reported note is someone else's article and stays out of the repo.
- **Hostile check.** In `pnpm dev` on a port other than 1420 and in the real window, with a control that does change the page.
- **Docs.** The Security section of `architecture.md` (SVG in a document, `data:` images).

**Not in this work:** SVGs in sentences, `<div>`s, lists or quotes; selecting text in the picture; recoloring; a way to turn the card off for an SVG made for dark pages; zoom, resize and export.

## P9.3-T86 to T88: Back and Forward

Owner report, 2026-12-19 (D81). Claims are F28 in the ISA (ISC-1484 to ISC-1497); ISC-80 and ISC-81 are reopened. No new setting.

**Cause.** `recordJump` in `src/documents/history.ts` has one caller, `followLinkFrom`. Tab switches, clicks, outline, search, references and Go to Line record nothing, so `canGoBack` and `canGoForward` stay false. Two suspects ruled out: the keys reach the command, and the menu is built again each time it opens, so its state is not stale.

**T86, record every move.** Closes ISC-80, ISC-81, ISC-1484 to ISC-1490, ISC-1494 (after T85).

- **First.** A failing test: two tab switches and two caret moves, then Alt+Left.
- **One observer.** It sees a change of the active tab (from the workbench layout) and caret moves (from `Document.forward`, which every follower's own selection change already goes through, with or without a view). Only moves in the active tab count. `recordJump` and its call in `links.ts` go, or a link would be recorded twice.
- **What counts.** Another tab, or 10 lines or more from the current location. A shorter move updates the current location. A transaction that changes text never adds one.
- **One journey.** A move less than 500 ms after the last one replaces the newest location, by comparing times, with no timer. Covers a held arrow key, the Go to Line preview and stepping through Find.
- **Guards.** Off during `visit()`, including the file it may open; reset after the session is restored, with the active tab as the only location.
- **Tabs with no caret.** `Location` gets a form with only a tab, so Back from Settings returns to the note and not to the place before it.
- **Cost.** One line lookup per caret move. Rerun the typing scenarios of `pnpm perf`.

**T87, land in the right place.** Closes ISC-1491 to ISC-1493 (after T86).

- **Edits.** Locations of an open document are mapped through each change of its master text. A closed document keeps the clamp.
- **Unreachable.** `step` goes on to the next location in the same press. A closed file is reopened, as today.
- **Scroll.** `reveal` puts the caret's line at the top, which is right for a jump and wrong here. Back selects the tab, and scrolls only when the place is off screen, to the middle.
- **Docs.** The history line of `architecture.md`; a note in the Phase 5 decisions that D81 replaces the links-only choice.
- **Real window.** Shortcuts and menu, two panes, Settings tab, closed tab.

**T88, mouse buttons.** Closes ISC-1496, ISC-1497; ISC-1495 is the owner's (after T87).

- One window listener in the capture phase runs the two commands for buttons 3 and 4, and stops the press there, so the editor does not place its caret and WebView2 does not navigate. Nothing while a dialog is open.

**T89, new default shortcuts.** Closes ISC-1498 (after T88).

- `Mod+Alt+,` and `Mod+Alt+.` replace Alt+Left and Alt+Right, which then do nothing.

**Not in this work:** keeping history over a restart, a history list, separate history per pane.

## P9.3-T90: Frontmatter row and opening caret

Owner request, 2026-12-19 (D82). Claims are F29 in the ISA (ISC-1499 to ISC-1513); ISC-238 is reworded and reopened. No new setting. One task, one commit (after T89).

**Cause.** A new document's master state has its selection at 0, every tab without a saved caret starts from it, and a caret that touches the block opens it.

**Opening caret.** Closes ISC-1499 to ISC-1504.

- **First.** A failing test: open a file with frontmatter and find the caret at 0.
- **One function.** `landingAfterFrontmatter(doc)` in `src/editor/livePreview/frontmatter.ts`, beside `frontmatterEnd`: the first empty line (blanks count as empty) in the 10 lines after the closing line; the line right after it when there is none or a code fence starts first; null with no frontmatter or no line after it.
- **New documents.** The `Document` constructor puts the master's selection there for Markdown files only (a `.yaml` file uses `---` between its documents), with no undo entry and no text change. A second tab of an open document still takes the caret of the first.
- **Restored tabs.** Both `seedCaret` calls in `src/documents/session.ts` treat a saved `{ anchor: 0, head: 0 }` as never placed. The place is worked out from the text the tab shows, an unsaved buffer included.
- **Not touched.** Jumps (links, search, outline, Go to Line), Ctrl+Home and a reload from disk work as today.
- **Scroll.** `Follower.show` centers the caret of a tab that has no remembered scroll, so a long frontmatter in Source view would open scrolled down. A caret nobody has placed yet opens the page at 0 instead; a placed or restored one is still centered. jsdom has no layout, so check this in the browser too.
- **Check.** The history of T86 starts with the new place as its only location.

**The row.** Closes ISC-238 and ISC-1505 to ISC-1512; ISC-1513 is the owner's.

- **Look.** shadcn's Item, outline variant, drawn in the widget's own DOM with theme tokens, since `src/editor/` imports no Vue: text column width, the border, radius and background of the existing blocks, accent on hover. Chevron, "Frontmatter", and the count at the right end in `--muted-foreground`. The chevron uses `icon()` from `codeCopy.ts`. Padding only, no margins.
- **Count.** Top-level keys read from the text: lines inside the fences that start in column 0 with a key and a colon. No YAML parser.
- **Closed.** Replaces the block, as the pill does. Pressing it puts the caret on the opening `---`, as today.
- **Open.** A second block widget before line 1, from the same `StateField`, chevron down. Pressing it puts the caret on `landingAfterFrontmatter`. No row when that is null. It takes no text, so `stepIntoBlock`, `textDrag.ts` and the hidden spans in `blocks/field.ts` must not treat it as a block to step into or drop on.
- **Hints.** "Show the frontmatter" and "Hide the frontmatter", through `data-hint`.
- **Reading view.** The block is replaced by nothing. Today the pill is drawn there and pressing it shows no YAML (read from the code; confirm first).
- **Minimap and line numbers.** `minimapPreview.ts` draws a full-width bar; `lineNumbers.ts` gives neither form of the row a number.
- **Tests.** New `tests/editor/frontmatterCaret.test.ts` and `tests/documents/frontmatterRestore.test.ts`; `frontmatter`, `lineNumbers` and `minimapPreview` in `tests/editor/`. Tests that count on a caret at 0 in a file with frontmatter change with it.
- **Docs.** The frontmatter, line number and minimap lines of `architecture.md`; "pill" becomes "row" in ISC-68, ISC-226 and ISC-614.

**Not in this work:** files without frontmatter (a first heading still shows its `#`), editing fields in a form, listing field names, remembering whether the block was open.

## P9.3-T91: A minimap that holds still

Owner report, 2026-12-19 (D83, with the measurements). Claims are F30 in the ISA (ISC-1514 to ISC-1525). No new setting. One task, one commit (after T90).

**Cause.** `readPage` in `minimapPreview.ts` places the page by CodeMirror's height map, where a line that was never drawn has a guessed height. Scrolling corrects the guesses, and everything below moves. `setState` on a tab switch drops the corrections.

**The height table.** `src/editor/minimapHeights.ts`, pure, no page.

- One height per line of the document and their running sums, from the text alone: no syntax tree, so a parser that is still catching up changes nothing. A light scan of lines tells headings, fenced code, tables, formulas, rules and text apart, in units that each start from a clean slate.
- Wrapping is counted with the width of each letter in the page's own fonts, breaking where the page does.
- What cannot be told from the text (the height of a drawn diagram, a formula, a picture, an HTML block, the frontmatter row) comes from the block widgets, read once when the tab is shown and for the lines an edit touches.
- An edit scans again from the unit before it until the units line up with the old ones.

**The page's measures.** `src/editor/minimapMetrics.ts`: hidden sample lines in the minimap's box, wearing the preview's own classes, give the height of a body line, each heading level and the lines of a code block; a canvas gives the letter widths. A change of any of them, or of the column, works the table out anew.

**Placing.** `readPage`, `pageTop`, `shadeOf`, `pressedPlace` and `draggedPlace` work in the table's heights. A place on screen is turned into the table through the block it is in, and back for a press and a drag. The shade keeps the height of the screen (ISC-1525, owner review). The minimap's window follows the top of the screen, not its height on the minimap, which changes as a block is drawn.

**Pictures.** The table takes a picture's height at the moment the editor is told of it, after 200 ms of stillness.

**Diagram guess.** `diagramWidget.ts` guesses an undrawn diagram from its kind and how many lines its source has, fitted to the gallery's drawn heights. The editor's own estimate uses it too.

**Tests.** New `tests/editor/minimapHeights.test.ts` and `tests/editor/diagramGuess.test.ts`; `minimapPage`, `minimapPreview` and `minimapEstimates` change with the functions. New fixture `tests/fixtures/plain-notes.md`: made-up headings, paragraphs, lists, code and a table.

**Check.** Real browser walk over the fixtures, first pass and after a tab switch; the real window; speed of typing and tab switch; `architecture.md`.

**Not in this work:** the editor's own scrollbar, Source view, drawing diagrams ahead of time to learn their size.

## Checks for the phase

- **Page tests:** themes and presets, the type scale and UI font settings, the preset list and preview, cards, the Sheet in both modes, colour formats.
- **Structure:** `ui-text-tokens` in `check-arch.mjs`; the native-title scan; ISA check.
- **Speed:** Settings is not on the startup or typing path, but the auto-reveal watcher (T38) runs once at start and lists the folders above the active file. Rerun `pnpm perf` startup once at phase end to confirm nothing moved (ISC-4).
