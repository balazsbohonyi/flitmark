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

The real window ran with `MDMATE_DATA_DIR` pointing at a scratch folder holding `{ "theme": "onyx" }`, so the owner's own settings were not touched. The window showed Onyx from the setting. Files given on the command line did not open in it, with forward or backslash paths. That is expected: `mdmate file.md` on a cold launch is ISC-163, which is still open, and nothing in `src-tauri/src` or `src` reads the arguments. So the tabs, a link, a checkbox and a code block were checked in `pnpm dev` on port 1431 (mock host).

## P9.3-T2: System and System Monospace presets

### D28: Consequences of the new default preset

`system` is the default, so everything that was measured at the old default (16 px text, line height 1.5) moved to the new one (16 px, line height 1.6). None of this was in the plan; the full suite found it.

- **Table estimate.** `ROW_HEIGHT` goes from 39 to 40.5 and `LIST_GAP_EXTRA` from 17 to 19 (the diagram widget now imports it instead of keeping a second copy). A table of five rows measured in Chrome under `pnpm dev`: header 43.03 px, body rows 40.5 px each, so `HEADER_EXTRA` (2.5) holds. `tests/editor/tableStyle.test.ts` takes the new numbers.
- **Diagram font "System".** `editor.diagramFont: "system"` is described as the system monospace, "what the System preset sets its body in". It keeps that meaning and reads the `system-mono` preset's body stack, so no diagram changes. Its row text and the setting's comment name System Monospace.
- **Copying System Monospace.** A user preset made from it writes `monospace` for heading and body and no code family, so the copy keeps the monospace. Writing the label "System Monospace" as a family would have fallen back to the system font. A copy of System writes empty families, as before, and follows the default.
- **User preset files** that leave out `lineHeight` now get 1.6, since the omitted fields come from the default preset.
- **Font names** of the System preset are "System UI" (heading and body) and "System Code", so the pickers read "Preset default (System UI)".
- **Inline code** in System is 0.95em. P9.1-T38 derived its scales from the x-height of the body font against the code font (0.82 and 0.9). The same measure in Chrome on Windows, `measureText('x')` at 100 px: system-ui 50, Cascadia Code (what `var(--font-mono)` resolves to) 52, so 50 / 52 = 0.96, rounded to 0.95. The first guess of 0.88 had no measurement behind it. Inline code then computes 15.2 px in the 16 px line and sits level with the text. ISC-1192 keeps its 16 / 1.6 and code 14 / 1.5 with no `refined:` row.
- **CSS fallbacks** of the editor theme follow the default preset: the body line height `var(--doc-line-height, 1.6)` (in `create.ts` and the list gap) and the inline code scale 0.95. `documentFonts.test.ts` pins the line-height fallback too.

## P9.3-T3: UI type scale

### D29: What the scale touched beyond the plan

- **The rule also scans `.ts`.** The plan named `.vue` and `.css`. The Outline panel sets its heading sizes in `src/features/outline/layout.ts` (15, 14 and 13 px), so a rule on `.vue` and `.css` alone would have let them stay fixed. They are now `calc(var(--ui-font-size) * 15 / 13)`, 14 / 13 and 13 / 13. The rule flags `text-[Npx]`, `font-size: Npx` and `fontSize: 'Npx'`, with comments blanked first.
- **shadcn button and toggle.** Both generated variants carried `text-[0.8rem]`. A new token `--text-compact` (12.8 / 13 of the UI size) replaces it, so the size is the same at 13px.
- **The preset specimen is a document surface.** Its heading, prose and code block show a document, so their sizes are the preset's own and must not follow the UI size (ISC-1199). The markup moved from `FontPresetCards.vue` to `PresetSpecimen.vue`, which `ui-text-tokens` names in its list of document surfaces, with 16, 14 and 12 px fixed. The `Built-in` badge next to it is chrome and uses `text-micro`.
- **Spacing does not scale.** Padding and widths stay in px and rem (the owner's choice in planning, since `view.zoom` scales everything). At 16px the sidebar rows are about 8px taller and the empty-state text wraps; at 11px everything fits with room to spare. Nothing clipped at either size.
- **The command palette** keeps its 575px width at every size, so at 16px it shows fewer characters per row, which is fine.
- **Two fixed widths found in the real app.** The clipping probe on the open Menu and the Settings groups at 16px found the title-bar menu cutting shortcuts (`min-w-64`, content width taken from the 16px-wide trigger) and the Advanced buttons spilling their labels (`w-[10.25rem]`, `w-[4.5rem]`, sized for 13px text). The menu is now `w-max min-w-64` and the buttons `min-w-[...]`, so they keep their width at 13px and grow with longer text. A row of buttons may now be a little ragged at 16px, which beats clipping.
- **`src/styles/` is not exempt.** The first draft of `ui-text-tokens` skipped the whole folder because `tokens.css` declares `--ui-font-size: 13px`. A stylesheet there could then set a fixed `font-size` unseen. The rule now reads `font-size` only when it is not part of a custom property name (`(?<![\w-])`), and a planted `src/styles/panel.css` fails it.
- **Verification note.** The first clipping script reported 80 to 90 hits on the Settings page at 11px and 16px. All were rows below the fold (text rectangles past y = 800), not clipped boxes. That script was too weak (it took the app root as the clipper and skipped scroll panes), so it was replaced by the claim's own probe (`scrollHeight` against `clientHeight`, plus a width check) run on each open surface, which is what found the two widths above.

## P9.3-T4: UI font settings

### D30: What the settings turned up beyond the plan

- **The default is empty, not "Inter".** The plan said default `Inter`, empty meaning Inter. With the default `Inter`, picking "Built-in" in the combobox (which clears the field) would write an empty string, a value that differs from the default and means the same, and the row would show as changed. With an empty default the key leaves the file and the row shows no mark. `Inter` typed by hand works and is expanded to the bundled variable face like any other family.
- **The family reaches the page as `--font-sans`.** `styles/tokens.css` already makes the body, every `font-sans` utility and `--font-heading` read that variable, so the one property on the root changes the menus, popovers, tooltips, dialogs and the palette (they are portaled to the body and inherit). `--ui-font-size` is set beside it. Both are set on every apply; a stack ends in the built-in one, so a font that is not installed falls back to Inter.
- **Toasts did not follow.** vue-sonner sets `font-family: ui-sans-serif, ...` on its toaster and `font-size: 13px` / `12px` on a toast. Read in `pnpm dev` with Georgia at 16px: the toast stayed in the system font at 13px while the rest of the window changed. `toasts.css` now sets the family to `var(--font-sans)`, the toast to `var(--text-chrome)` and its description to `var(--text-xs)`, with a doubled attribute selector so it wins whatever the library's order.
- **The label of a callout box in the editor** (`livePreview/box.ts`, the small "Note" tag drawn by CSS) already read `var(--font-sans)`, so it now follows the interface font. It is a label of the window's kind and not document text, so it was left as is; its size is a fraction of the document size and does not move.
- **A refused size keeps the last good one.** ISC-1201 says 13 is used. Every other number setting keeps the last good value and says so in the notice, and the size on screen then stays in 11 to 16. From a fresh start that value is 13. The claim's wording is refined in the ISA Decisions.
- **Where the tests live.** The plan names `tests/features/settings/uiFont.test.ts` and `tests/features/settings/settingsView.test.ts`. This repo keeps them flat in `tests/features/`, so the files are `uiFont.test.ts` (new), `settingsView.test.ts` and `subGroups.test.ts`, and the Test Strategy rows name them.

## P9.3-T5: Preset list and preview

### D31: Choices the plan left open

- **Renamed, not kept.** `FontPresetCards.vue` is `FontPresetList.vue` and its test `fontPresetList.test.ts`. The attributes follow: `data-font-preset-row` (was `-card`) and `data-font-preset-list` (was `-cards`, also named by the scrollbar rule in `tokens.css` and its test).
- **"As tall as the preview".** In the wide layout the left column is positioned absolutely over a cell whose height comes from the preview, so the filter, the button and the list together are as tall as the preview and the list takes what the toolbar leaves; below 640px the column is in the flow and the list is capped at 18rem. The preview has a floor of 22rem so a creation form, which is taller than the toolbar, never squeezes the list to nothing. T6 makes the preview taller.
- **What a row shows.** Name, Built-in badge, ellipsis menu, as the plan says. The font names and the size line moved to the footer of the preview and describe the preset in use. The green "In use" label is gone (the selected background says it), and the "Customized" label moved to the header of the preview, where it sits beside the preview of what the overrides are applied to; Update preset and Save as new stay in the toolbar under the filter.
- **Broken preset files** are rows at the end of the list with their message and a Delete button, as they were cards in the grid.
- **When it scrolls.** The active row is brought into view on open, after a change of the preset, of the filter text or of the number of presets, and when the creation form opens or closes (the form changes the list's height). A resize of the window does not re-scroll.
- **Open folder.** The plan lists it in the row menu, so built-in rows have it after Duplicate and custom rows after Rename, before Delete. It opens the font-presets folder (`openFontPresetsFolder`), the same call the toolbar button of the old grid made.
- **Older claims reworded.** ISC-719, 726, 732, 733, 738, 739 and 740 named cards, a 2/3-column grid and `In use`; they now say rows, list and preview. ISC-740 is replaced by "the layout does not change with the number of presets", with a test that mounts 5 and 17 presets. See the `refined:` row in ISA Decisions.
- **Architecture doc.** `architecture.md` also catches up for T2 to T4 here (five presets, `ui.fontFamily` and `ui.fontSize`, the type scale).
- **Filter field.** It lost its right padding until text is typed (the clear button then needs it), so the placeholder fits the 300px column.

### D32: Choices the plan left open (T6)

- **Preset pixels, not fixed ones.** T3 drew the specimen at 16 / 14 / 12px. It now takes the preset's `size`, `lineHeight`, `headingScale`, `codeSize` and `codeLineHeight`, as the plan says, so Compact density and a user's overrides are not applied (the preview shows the preset, with the Customized label saying overrides exist). The `uiTypeScale` test that read 16 / 14 / 12 reads the preset now.
- **One highlighter.** `tokenClasses` moved from `minimap.ts` to `highlight.ts` next to the rules it is made from; the minimap imports it, and `codeSpans.ts` uses it. No new rule list.
- **Language loading.** `codeSpans` goes through `languageForFile('sample.ts')`, so the parser stays out of the entry bundle (`languages-lazy` holds). Until it loads, the block shows the plain text; a failed load leaves it plain.
- **Wrap, not scroll.** The block wraps in a narrow column. Journal's code font at 46 characters needed 401px in a 332px block, and a scrollbar inside a preview reads as a defect. Lines are at most 40 characters, so a wide column never wraps.
- **Content.** A note on sanding a shelf: concrete, no lorem. The link is inert (`href="#"`, not focusable).
- **Sample headings are divs.** The plan says H1 and H2, but the sample's headings are styled `div`s (`data-sample="h1"`, `"h2"`). Heading elements would join the Settings page's heading tree, and the ISC-463 scan forbids written h2/h3 in settings features. The page root carries the body family; paragraphs and the list inherit it.
- **Inert link.** `href="#"` with `@click.prevent` and no tab stop: a plain `#` link added `#` to the address in the dev page.
- **Compact and overrides.** The preview is the preset as defined; the footer under it is the effective size and line height (ISC-726). With Compact on or a size overridden the two differ on screen (Journal in Compact: page 18px, footer 15px / 1.5). Left as the plan reads; raised for the owner's ISC-1214 walk.
- **Test path.** `tests/features/presetPreview.test.ts`, flat like the other feature tests, not the plan's `tests/features/settings/`.

### D33: Choices the plan left open (T7)

- **No swatches.** The old rows had five swatches with tooltips (ISC-485). The picture of the app shows the same colors in place, so they are gone; ISC-485 is superseded by ISC-1216. The color editor keeps its own swatches.
- **The card is a radio.** The picture is one `button role="radio"` with the theme's name as its label, so keyboard and screen reader users use it without the footer; a click on the name does the same for the mouse. The row's outer element is not the control because the copy icon and the menu sit inside the card, and a button cannot hold buttons.
- **Drawn from resolved tokens.** `ThemeCardArt` paints each bar with the color `effectiveTokens` gives for the theme, not with the live `bg-*` classes `MiniApp.vue` uses, because only the theme in force has live tokens. System is two arts, clipped at 50%.
- **The Theme row.** It is no longer drawn (`inCards`), so there is no Modified dot or per-row reset for `theme`; the cards show the theme in use. Its description says "colors" so a search for "color" finds it. A search shows the cards when it finds this row, by its words or key (theme, color, operating, system) and by no other row: a first version also fired on the Theme colors group, which put six cards above every Editor row for the word "editor" and left "No setting matches that" beside them for words only the hidden rows had.
- **Problem line.** The text that sat under the Theme row ("theme ghost is not a theme, using Dark") is a line above the cards, from the same `errorOf('theme')`.
- **Show in folder** opens the themes folder (`openThemesFolder`), not the file selected in it: `reveal_entry` only takes paths inside a workspace root or an open document, and the themes folder is neither. Revealing the file needs a Rust change this task does not make; raised for the owner.
- **Where the grid stands.** Where "Themes" stood, above Theme colors, as the plan says; not moved to the top of Appearance.
- **Edit colors, Duplicate and New theme** keep their editors and form below the grid, as the plan says until T8 and T9.

### D34: Choices the plan left open (T8)

- **The Sheet is drawn inside the Settings screen.** `SheetContent` got two props after generation, `portal` and `overlay` (both on by default, as generated); the theme Sheet turns both off and passes `absolute`, so it sits in the Settings root (`relative`, `overflow-hidden`), not the body. It is non-modal (`:modal="false"`) with `@interact-outside.prevent`, so a click on a card never dismisses it. The generated overlay's `bg-black/10` became `bg-background/60` (the alert dialog's colour) because `no-hard-coded-colors` rejects palette classes; the overlay is not drawn.
- **It edits the theme in force.** A click on another card makes that theme active and the Sheet follows; there is no second "theme being edited". `ThemeSheet` shuts when the theme in force has no user file (a built-in card, a change in settings.json, deleting the edited theme), and it does not wait open for the next one.
- **Opening.** `themeSheetOpen` replaces `editorScrollRequests`. `selectAndShow` (New theme, Duplicate, Edit colors) opens the Sheet from the `after` of `requestSettingChange`, once `whenUserThemeIs` sees the theme in force. With unsaved settings.json edits the question comes first and the Sheet opens after Save; Cancel opens nothing. An earlier version waited three seconds after a refusal.
- **Options rows.** Show colors as and Hide contrast warnings are `SettingRow`s drawn by SettingsView in the Sheet's `options` slot (the `settings-lazy` rule forbids `ThemeSheet` importing `SettingRow`), both `stacked` because the two-column row is cramped at 440px. Both are `inEditor`: not on the page, not in a search.
- **Room for the Sheet.** While open, the page panel keeps 29rem of right padding when the Settings pane is at least 66rem wide (a container query on the root), so the grid reflows into the space left and the New theme button stays reachable. In a narrower pane (for example with the preview split open at 1500px, where Settings is 630px) the Sheet covers the page. A narrow pane with the cards visible is not possible at 440px; raised for the owner.
- **Filter.** Matches a token's label or name, in any case, and also `--name` as written under the label. A group with no match is hidden; "No color matches that." shows when none is left. It starts empty each time the Sheet opens. Escape closes the Sheet even when the Filter holds text.
- **Focus.** The Sheet has no trigger, so closing it puts the focus on the select button of the card in use (it fell to the page body). On opening the focus goes to the Filter field.
- **The built-in "Customize" notice and Duplicate button are gone** from `ThemeColors`, which draws nothing for a built-in theme. `customizeTheme()` is now only called by tests; ISC-380 and ISC-453 still probe it. No command opens the theme preview, so a built-in theme cannot open it (ISC-524 superseded); raised for the owner.
- **Test paths.** `tests/features/themeSheet.test.ts`, flat like the others; the removed-group claim (ISC-1228) is checked in `themeSheet.test.ts`, `subGroups.test.ts` and `themeSettings.test.ts`, not `settingsView.test.ts`. The ISC-511 and ISC-524 Preview tests moved from `themeCards.test.ts` into `themeSheet.test.ts`.

### D35: Choices the plan left open (T9)

- **The draft is memory only.** `themeDraft` (kind, source label, name, palette, colors, from) lives in `features/themes/store.ts`; nothing touches a file until Create theme. `applyCurrentTheme` paints the draft over the theme in force on every rebuild, so a file or settings.json change cannot remove it; `previewThemeColor` is not used for drafts.
- **Ways out.** Cancel, Escape, the close button and `ThemeSheet` unmounting (the Settings tab closed, or another tab shown in that pane) drop the draft and repaint what is in force then. If `theme` changed from outside during the draft, the draft stays on the page and Cancel shows the new theme.
- **Create theme.** `createFromDraft` writes the draft's name, palette and colors (not the source's) through the same `makeTheme` as `createTheme` and `copyTheme`, selects the file and then drops the draft, so the page never flashes the old theme. With unsaved settings.json edits the file is written and the question comes first: Save selects it and opens the Sheet as the editor, Cancel keeps the file and leaves `theme` and the Sheet as they were. Both are tested.
- **Cards during a draft.** The list is `inert` and dimmed (`:inert="drafting || undefined"`: `:inert="drafting"` rendered `inert="false"`, which makes a node inert), and `select`, `editTheme` and `startThemeDraft` refuse as well, because jsdom ignores `inert` and the tests could not otherwise show it. Only `ThemeCards.vue` calls these functions today (no command, shortcut or menu-bar item does), so the guards are a second line, not a fix for a reachable hole. New theme, the copy icon and the menu items do nothing mid-draft; Rename and Delete are left to `inert`, since neither changes `theme` or the draft.
- **Start from** replaces the draft's colors with those of the chosen palette (typed edits are lost, no question), "The theme in use" included. The six buttons wrap (`ChoiceGroup` got an optional `wrap`: separate buttons, `flex-wrap`), since in a 27.5rem Sheet they made the form wider than the body.
- **New theme** moved below the grid (ISC-1231), the intro text lost its button. The inline form, `themeForm`, `openThemeForm` and the scroll watcher were removed; the draft form kept the old data attributes (`data-theme-new-form`, `-new-name`, `-new-from`, `-new-create`, `-new-cancel`, `-new-error`, `-copy-of`, `data-theme-form-kind`), so older probes still find it.
- **Focus.** A draft puts the focus in Name with its text selected; the edit mode keeps the Filter.
- **Test paths.** `tests/features/themeDraft.test.ts`, flat (the Test Strategy rows said `tests/features/themes/`).

### D41: Choices the plan left open (T15)

- **Stack breakpoint 40rem to 56rem.** With a 24rem list the card beside it at the old 40rem breakpoint was 228 px wide at a 654 px container and the longer paragraph overflowed it by up to 278 px. At 800 px Editorial and Journal still lost 22 px; at 880 px nothing is cut. So the columns now stack below 56rem (896 px); ISC-1257 said 40rem and now says 56rem. The stacked card is 26rem tall (it was 18rem, the longer paragraph needs it): in a 629 px container nothing is cut, at 494 px one pixel of Editorial, at 394 px up to 48 px (the code block's last lines), at 294 px up to 176 px. The card never scrolls, so a pane that narrow cuts the bottom, as the plan allowed.
- **Seven rows, fixed.** The list box is `h-[calc(25rem+2px)]` (7 rows of 3rem, 6 gaps and the padding of 0.5rem, the border), not a cap: with the five built-ins the box was 402 px in the browser and the rows end 5 rows down, with empty space under them, as asked. A test checks the class is the same with 5 and with 14 presets and that the number is 7 rows' worth.
- **Compact reaches the card through `applyDensity`.** `PresetSpecimen` takes the density and sets its body, heading, code size and line heights from the same function the editor uses; the heading scale and inline code scale are unchanged by density, as in the editor. Measured in the browser at 17 px: Compact gives 15 px body, 18.75 px heading, 12 px code.
- **System at 17.** The System preset's body is 17 (Compact 15). The CSS fallbacks that stand in for a settings file not read yet (`--doc-size, 16px` and `calc(14 / 16)` in the editor theme files) move to 17 with it, because `documentFonts.test.ts` holds them to the System values. The table height estimates in `blocks/widgets.ts` assumed 16 px text: `ROW_HEIGHT` 40.5 to 43, `HEADER_EXTRA` 2.5 to 2.6 and `LIST_GAP_EXTRA` 19 to 20, from the same rules as before (`tableStyle.test.ts` derives them). Measured in Chrome at 17 px, a table of a header and four body rows: body rows 42.97 px, header 45.59 px, the table 217.47 px (an estimate of 5 rows + 2.6 + 16 padding is 233.6, the table plus its padding 233.47).
- **"The new System theme".** Read as the System font preset, as in D40; the owner said "16px to 17px", which only a font size can be. Owner item: confirm.
- **The New preset form** now has its labels (Name, Start from) beside the fields: the 24rem column has the room, which T12's note about the 16rem column said it did not. Seen in a screenshot, with the Save as new row of a customized preset under the toolbar: nothing overlaps.
- **Panes under 56rem.** A Settings pane under about 900 px, such as one beside a Theme preview, now stacks the Fonts section where it used to stack under 640 px.
- **Tests that pinned 16.** `settingsView.test.ts` (the size default, the reset test that typed 17 now types 18), `documentFonts.test.ts`, `fontPresets.test.ts`, `fontPresetFile.test.ts`, `lineHeight`, `lineNumbers`, `listSpacing` and `tableStyle` follow 17. The specimen test file is `tests/features/presetPreview.test.ts`; the Test Strategy rows said `presetSpecimen.test.ts`.

### D40: Choices the plan left open (T14)

- **The buttons were primary, the label was not.** The owner doubted the white-label buttons were `bg-primary`. They are: Create preset (`Create`), Create theme and Done are plain default Buttons of size sm. What they lacked was the label color. `cn` (the `cn` package, a table-driven tailwind-merge) takes a custom size such as `text-compact` for a text color, so in `cn(buttonVariants(...), props.class)` the later `text-compact` of size sm replaced the earlier `text-primary-foreground` (checked: `cn('bg-primary text-primary-foreground', 'text-compact')` returns `bg-primary text-compact`; `text-sm` and `text-xs` keep both). The label then inherited the page foreground. The chosen Comfort never showed it because its on-state classes carry the color with a `data-[state=on]:` prefix, which no size class touches.
- **Fix.** Button size sm and Toggle size sm write the size `text-[length:var(--text-compact)]`, which the merge reads as a size (checked the same way) and which compiles to the same `font-size` (12.8 px at the default, measured). The proper fix is the `cn/vite` plugin generating tables from the `@theme` scale (it reads `--text-*`), with `createCn` in `lib/utils.ts`; every generated shadcn file imports `cn` from the package, so that is more than this task. Nothing outside `components/ui` passes a custom size through a `class` to a merged component (scanned all `.vue` files), so the two cva strings were the only places.
- **Side effect.** The secondary, destructive and link variants of size sm also drew the page foreground and now draw their own label colors. The app has no size-sm Button of those variants today (the destructive buttons are AlertDialogAction at the default size), so no screen changes except the three action buttons.
- **Line height of size sm.** With `text-compact` read as a size, `cn` now drops the base `text-sm` from Button sm and Toggle sm, so their line height is the inherited 20 px instead of the 18.29 px `text-sm` gave (measured at UI sizes 11, 13, 16 and 20, before and after, on New theme). Their height is a fixed 28 px (`h-7`) and they do not wrap, so the box does not change; the text stays centered by the flex row. Font size (12.8 px) and height (28 px) are unchanged. Applies to every size-sm Button and Toggle.
- **Inline code in System** was 0.95, from the x-height of system-ui against Cascadia Code (D28). The owner wrote "in the new System theme" in a list about the fonts section, so this is the System font preset and the other themes are the other presets (themes set colors only and cannot change a size); the plan had read it as the theme card. The owner reads it as bigger than the text, and the width is why: Cascadia Code is about a fifth wider, so a level x-height looks bigger. System takes 0.9, as Editorial, Modern and Journal have it (x-height 0.94 of the body's, width 1.13 of it). 14.4 px in a 16 px line. D28's line on 0.95 is superseded.
- **Comfort and Compact** are not moved (measured after the line-height change above). The text box sits 6 px under the top and 7 above the bottom of the 28 px button at the default, and the glyphs are half a pixel off in either direction (the `p` of Compact reaches 3 px below the baseline, Comfort has no descender). Centering the letters would take a half-pixel shift, which text drawn on whole pixels cannot hold. Owner item: if it still looks off, say so and it becomes a task for a 29 px button or a 1 px nudge.

### D39: Choices the plan left open (T13)

- **Rebuilt, not kept.** The plan wanted the Settings screen not to unmount when Preview splits the area. A pane that becomes a split moves the tab's screen to another place in the tree, so Vue builds it anew whatever we do. The fix is on the state side: the draft (`themeDraft`) and the Sheet (`themeSheetOpen`) are in `features/themes/store.ts` and survive, and `ThemeSheet`'s `onBeforeUnmount` drops them only when `settingsTabIsShown()` (new, in `workbench/store.ts`: the Settings tab is open and is the tab its pane shows) is false. Closing the tab, or another tab shown in its pane, still drops the draft (D35).
- **A preview in the Settings pane.** `openThemePreviewTab` used to show an open preview wherever it was, so a preview dragged into the Settings tab's pane became that pane's view, hid the Settings tab and dropped the draft the press came from. It now moves such a preview into the neighbouring pane (a new pane to the right when there is none) first. Changes D35 only in that Preview never hides the Settings tab. Not checked: a drag of the Settings tab itself into another pane with a draft open (not tested, not tried in the browser).
- **What a rebuild costs.** The page scrolls back to the top and a Sheet sliding in plays its entrance again. Not fixed.
- **Token names.** The label, the Reset button and the name are one flex line: the name is `ml-auto shrink-0`, so it ends where the color field below it ends, with or without a Reset button. The label is no longer one box with the name, so the usage hint is on both (the label and the name); a long label wraps, the name does not.
- **Spacing.** Color groups are `mt-8` (2rem), not `mt-5`.
- **Tests.** The unmount test for a closed tab now closes the tab first, as the strip does; a screen built anew is a second mount of the same tab in `themeDraft.test.ts` (jsdom has no pane tree to split).
- **Timeouts.** Two Sheet tests that build every token row twice (the Preview-keeps-the-draft test in `themeDraft.test.ts`, "opens again with an empty Filter" in `themeSheet.test.ts`) took about 5 s in the full parallel run (about 4 minutes, 265 workers) and hit the 5 s default; alone they take about 2 s. Each now has a 20 s limit, as `tree.test.ts` does. Two hints per token (the label and the name each carry one) made the second test about 15% slower than before (1.8 s to 2.1 s alone).

### D38: Choices the plan left open (T12)

- **The column sets the height.** The list column is its own height (the filter row, then at most six rows) and the card fills from its edges (`absolute inset-0`), so the card is as tall as the column whatever it holds. The layout has a `min-h-[20rem]` so a filter that leaves one row, or the five built-ins alone, does not squash the card; stacked, the card is `h-72`.
- **Six rows from a fixed row height.** A row is `h-12` (a 24px first line, a 16px second one and 4px above and below) whatever the UI size, the list has 8px of padding and 8px gaps, and its cap is six rows, five gaps and the padding, `21.5rem` plus the 2px border. A test derives the cap from the classes, so changing one without the others fails. Read at a UI size of 16px (the largest): the two lines still fit. A row being renamed is `min-h-12` and grows with its message.
- **The outline.** The row in use has the same outline as a theme card (2px, ring color) at a 2px offset, and no background of its own; hover keeps the soft background. `focus-visible:outline-none` is on the rows not in use only: on the row in use it set `outline-style: none` under keyboard focus and the selection disappeared (a mouse click does not set `:focus-visible`, so only Tab showed it). With keyboard focus the row in use has both its outline and the focus ring. The list's padding and gaps are the room the outline needs, and `scrollActivePresetIntoView` leaves 8px (was 4) so the outline is not cut at the edge when the list scrolls to the row.
- **Tooltips only when cut.** The combination and the name use `HoverHint` with `whenTruncated`: the whole text appears when, and only when, the row cut it. No native `title`.
- **The card.** A heading at the third heading size (the owner said h3 or h4; it is a `div` with `data-sample="h3"`, because the page has its own headings), one paragraph with `wait(20)` in inline code, and a five-line TypeScript function, highlighted by the theme as before. The old footer text is gone: the fonts and the size are in the rows. `PresetSpecimen` is shared by nothing else, so T6's page (H1, H2, a list, 19 lines) was replaced in place, and ISC-1211 was rewritten to match.
- **The New preset form.** In the 16rem column its labels sit above their fields (Name, Start from) instead of beside them, because the fields need 10rem. It looks right (screenshot at 1920 px), so it was left; the column grows with it and the card with the column. With an override set, the Save as new button sits on its own line below the filter.
- **Filter.** The placeholder is "Filter…": the field is 9.7rem wide in a 16rem column and "Filter presets or fonts…" was cut. It still matches names and fonts.
- **Pin.** `uiFont.test.ts` pins the number of font-family settings in `PresetSpecimen.vue` at 4 (was 5; the H2 went).
- **Runner.** Twice `pnpm exec vitest run <files>` failed with "Vitest failed to find the runner", the second time on files I had not touched, which passed when run through `pnpm test:web <files>` and in the full run. Not understood; `pnpm test:web` is what the gate uses.
- **Not run in a real Tauri window.** The checks are the vitest suite and `pnpm dev` in a real browser with the mock host.

### D37: Choices the plan left open (T11)

- **System first and the default.** `theme` defaults to `system` (nobody uses the app yet). The card order is a list local to `ThemeCards.vue` (System, Dark, Light, Onyx, Sepia, Monochrome, then the user's by name); `BUILT_IN_IDS` keeps its order because the palette's Switch Theme list and other code read it, so that list still runs Dark, Light, Sepia, Monochrome, Onyx, System.
- **Card size.** The grid is `repeat(auto-fill, minmax(min(100%, 13rem), 20rem))` with `gap-6` and `p-2`, left-aligned: a card is 320 px at most (T7's were 463 px at 1920 px, so 31% less), 13rem at least, and the 2px outline at a 4px offset has the gap and the grid padding to sit in.
- **Outline, not ring.** The card in use draws `outline-2 outline-offset-4 outline-ring`; the border stays the border color, so the card edge does not change when it is picked. The card is `overflow-hidden`, but an outline is not part of its box, and the probe found no ancestor that clips it sideways.
- **Dirty dot.** The dot is `primary`, the color of the real tab marker (`TabStripItem.vue` uses `bg-primary`), drawn inside the active tab, with the label bar narrowed to make room.
- **Swatches.** Five squares per card in the old table's order (background, card, foreground, primary, accent); System shows three of Light and three of Dark (background, foreground, primary). They are aria-hidden and have no tooltip: the card name already carries the meaning and a native `title` is banned.
- **First paint.** `index.html` and the Tauri window stay on Dark. The window is hidden until the page has applied the theme (ISC-458), so the static paint is never seen; ISC-458 now says so. Not watched in a real Tauri window.
- **Copy of the theme in force.** The UI always names the theme it copies (`of: row.id`); only `customizeTheme()`, which nothing in `src` calls, copies "the one in force", and with System that is "System copy", based on whichever of Light and Dark the OS shows. `tests/features/themes.test.ts` has a test for it.
- **The palette list differs from the cards.** Switch Theme (Ctrl+T) keeps the `BUILT_IN_IDS` order with System last, so a fresh install opens it on its last row, while the cards put System first. Left for the owner to decide.
- **Minimum width.** A card is `min(100%, 13rem)` at least: in a pane narrower than that (a 700 px window leaves a 194 px grid) it is the pane, 178 px, and nothing overflows.
- **Test paths and rewritten tests.** ISC-1241 reads the default in `tests/lib/settingsFile.test.ts`, not a `settings.test.ts` that does not exist. Tests that relied on Dark as the default (palette Switch Theme, themes Customize, themeManage copy, themeStartup) now put `"theme": "dark"` in their settings file or expect System.

### D36: Choices the plan left open (T10)

- **One grammar, in `lib/color.ts`.** `checkThemeColor` sends `rgb`/`hsl` text to `tryParseColor`, which is strict (see the ISA Decisions row for the rules). The plan wrote the allowlist in `themeFile.ts`; keeping the ranges where the value is read means the allowlist, the contrast code, the picker and the swatch cannot disagree. The oklch regex stays in `themeFile.ts` as it was.
- **Stricter than CSS, on purpose.** CSS clamps `rgb(300 0 0)` and accepts `hsl(200 50 50)`; the allowlist refuses both, because a clamped value would read as a different color here than on the page, and the comma form of hsl needs the percent signs anyway (CSS refuses it without them). Anything refused is still shown with its reason and written nowhere.
- **Written in the comma form, from the 8-bit channels.** Hue, saturation, lightness and alpha get three decimals, which is what makes every 8-bit color come back exactly (whole numbers do not). A grey has hue 0.
- **Test order.** The hostile list went into `themeFile.test.ts` first: the accepted cases failed and every hostile one passed against the old code, then the parser and the allowlist were widened.
- **The real browser is the falsifier for the claim.** A probe over 11,743 generated strings checks `CSS.supports` and canvas pixels for everything the allowlist accepts. jsdom cannot paint, so the "same color on the page" half of ISC-1240 rests on that probe plus the parse-equality tests.
- **Labels.** The Show colors as options read Hex, RGB, HSL, OKLCH; Hex used to read "Hex (#rrggbb)".
- **A `SettingsView` bug found on the way.** The Select turned every value but `oklch` into `hex`; RGB and HSL would have been saved as hex. It now looks the value up in `COLOR_FORMATS` and ignores one that is not there.
- **Test paths.** ISC-1236 is tested in `tests/features/subGroups.test.ts`, ISC-1238 in `themeColors.test.ts` and `themeManage.test.ts`, ISC-1237 in the new `tests/lib/colorFormat.test.ts`; the Test Strategy rows named `tests/features/themes/themeSheet.test.ts`.
