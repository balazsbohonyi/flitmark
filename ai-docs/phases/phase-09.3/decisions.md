# Phase 9.3 decisions

Deviations from `plan.md` and choices it left open. The same decisions are in the Decisions section of `ISA.md`.

## Planning interview (2026-12-12)

The owner and the agent settled the phase in one interview before any code. The owner brought four screenshots: the GitHub Copilot desktop theme picker and the T3 Code colour scheme cards (models for the theme cards), the T3 Code "Create theme" panel (model for the Sheet), and the T3 Code dark window (model for Onyx). The facts behind the questions came from reading Flitmark: `tokens.css`, `fontPresets.ts`, `customize.ts`, `SettingsView.vue`, `ThemeList.vue` and the settings schema.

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

The real window ran with `FLITMARK_DATA_DIR` pointing at a scratch folder holding `{ "theme": "onyx" }`, so the owner's own settings were not touched. The window showed Onyx from the setting. Files given on the command line did not open in it, with forward or backslash paths. That is expected: `flitmark file.md` on a cold launch is ISC-163, which is still open, and nothing in `src-tauri/src` or `src` reads the arguments. So the tabs, a link, a checkbox and a code block were checked in `pnpm dev` on port 1431 (mock host).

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

### D83: A minimap that holds still (owner report and grill, 2026-12-19)

The owner showed in a video that the minimap makes small jumps while scrolling, because what it draws grows taller. Measured in a browser on `pnpm dev`, 60 px steps from the top, a first pass (the gallery in 120 px steps):

| Document | Page height, start to end of the pass | Biggest jump on the minimap |
| --- | --- | --- |
| Short one-line text | 0% | none |
| A note of headings and short list items, 200 lines | +2% | 6 px |
| A guide with lists, code, tables and one diagram, 250 lines | -1% | 13 px |
| Generated headings and paragraphs | +15% | 13 px |
| `math-mermaid.md` | +9% | 35 px |
| `math-mermaid-gallery.md` | +57% | 105 px |

- **Cause.** `readPage` places everything by CodeMirror's height map. A line that was never on screen has a guessed height, and each correction moves all that is below it.
- **When.** A second pass is nearly still (under 3 px). The jumps come back after a tab switch, because `view.setState` drops the measured heights.
- **What is off.** Headings, guessed at body height; wrapped text; in the gallery, 58 diagrams guessed at 220 px that are about 420 px on average.

The owner's answers:

- **Heights of its own.** The minimap works heights out from the text, the heading sizes and the real fonts, and measured heights never replace them while scrolling. A block may be a little taller or shorter there than on the page. Not chosen: better guesses alone, which make the jumps smaller but leave them; easing the jumps over a few frames, which cannot help a page that fits the minimap whole.
- **Diagrams, formulas, HTML blocks.** They keep the first guess while the tab stays shown and take the real height the next time it is. Not chosen: correcting them when the scroll stops, a visible shift each time.
- **What may lay it out again.** Edits, the width of the pane, fonts and themes, and picture sizes once the page was still for 200 ms, as today.
- **Scope.** Live preview and Reading view. Source view is placed by lines. The editor's own scrollbar moves for the same reason and is separate work.

Found while building it (2026-12-20):

- **Width of the minimap.** It came from CodeMirror's letter width, which is measured again from a short line that comes into view. In the real window the minimap went from 96 to 91 columns in the middle of a scroll; the browser never showed it. In a live preview tab it now comes from the page's own font.
- **Tab switch.** Reading the whole text on each switch took it to 60 ms, over the 50 ms of ISC-6. The heights of a tab are kept when it is hidden, and edits made meanwhile are read in when it comes back.
- **Late blocks.** A block the parser reaches after the tab was shown is taken in like a picture, once the page was still for 200 ms.
- **Resizing the pane.** A text of more than a million letters keeps its heights until the width has held for 150 ms.
- **Formulas.** No drawn height is remembered for them, so they keep their guess after a tab switch too.
- **What is left.** Where a block is much shorter on the page than its guess, the scroll passes it quickly, so the whole picture moves faster for a step or two. Nothing is stretched. It shows in the gallery only, where the picture moves up to 23 px in a step that usually moves it 8. That missed the 1 px of ISC-1515; the owner tried it and accepted it, and the claim says so now.

| Measured after | Before | After |
| --- | --- | --- |
| Plain notes, biggest jump in the browser | 20.5 px | 0.3 px |
| `math-mermaid.md` | 35.4 px | 0 |
| `math-mermaid-gallery.md` | 105 px | 1.5 px at the first and last step, at most 1 px elsewhere |
| Gallery in the release app, steps out of line of 508 | 25 | 13 on the first pass, 6 after a tab switch |
| Tab switch, p95, Windows release | 44 ms | 36.5 ms |
| Typing in 1 MiB, p95, Windows release, two runs each | 14.5 and 12.9 ms | 14.2 and 13.7 ms |

**The shade keeps its size (owner review, 2026-12-20).** The shade reached from the first to the last line on screen, so beside a diagram taller or shorter than its guess it changed its size. It now has the height of the screen, always. One line of the screen says where it goes: the top one at the start of the text, the bottom one at its end, and one as far down the screen as the page is scrolled in between. So it starts and ends at the edges of the minimap and never jumps. Beside a wrong guess its edges are a little off the lines at the edges of the screen, and a drag can have it a few px from the pointer. Not chosen: drawing all diagrams ahead of time to learn their heights, which costs work on every open.

The browser rows were measured before the width fix and the last speed change; the release rows on the final code.

### D82: Frontmatter row and opening caret (grill, 2026-12-19)

A note with frontmatter always opened with the YAML showing, because the caret starts on line 1, and the pill looked like nothing else in the app. The owner's answers:

- **Caret.** The first empty line after the closing `---`, even when it comes after a heading. The agent had proposed the line right after it; the owner's choice also keeps a heading's `#` hidden.
- **Limit.** 10 lines. With no empty line there, or a code block first, the line right after the block.
- **Nothing after the block.** It opens expanded. The file is never changed to make room.
- **Restored tabs.** A saved caret at 0 counts as never placed; every other one is kept.
- **Source view.** The same place.
- **Look.** shadcn's Item: a full-width outlined row with a chevron and a field count. Not chosen: a Collapsible trigger with no box (the agent's proposal) and a small outline Button. Badge was left out, being a pill too.
- **Open state.** The row stays above the YAML and closes it.
- **Reading view.** Hidden.
- **Files without frontmatter.** Unchanged.

Proposed by the agent and agreed by the owner: the count is of top-level keys, with none shown for zero; a full-width bar in the minimap; no line number; the caret on the opening `---` after a press on the closed row.

Changed while building: the open row has its own `StateField` (`blocks/frontmatterRow.ts`) instead of the block layer's, because everything that reads the block layer takes its widgets to stand in place of text. Added while building, found in the browser: a step up into a block that starts the document lands on its last line, and a view switched at the top of the page stays at the top.

### D81: Back and Forward remember every move (owner report, 2026-12-19)

The owner switched tabs and moved the caret, and found Alt+Left, Alt+Right and both Go menu items dead. P5-T3 had recorded followed links only, on purpose ("Tab switches, clicks and searches are not recorded"). That choice is withdrawn: the commands' own descriptions promise "your previous cursor location or tab".

Proposed by the agent and agreed by the owner:

- **Distance.** 10 lines make a new location.
- **Journey.** Moves less than 500 ms apart count as one.
- **Tabs with no caret.** Settings and image tabs count while they are open.
- **One history** for all panes, kept for the session only.
- **Mouse buttons.** The back and forward buttons do the same (T88).

Found while building T86: a jump by `reveal` (link, outline, search hit, reference) counts at any distance, and nothing counts while the Go to Line box is open. The observer uses `watchDocuments` instead of `Document.forward`.

Rejected: a recording call in each jump, because the next new jump would miss it.

**Shortcuts (T89, owner request).** Ctrl+Alt+< and Ctrl+Alt+> replace Alt+Left and Alt+Right. They are bound as `Mod+Alt+,` and `Mod+Alt+.`, the same keys on a US keyboard pressed without Shift, and menus show them that way. A literal < would need Shift on a US keyboard, and on a German one its key with AltGr types a pipe, which tables need. Alt+Left and Alt+Right stay out of the editor's keymap, so an old habit does nothing instead of moving the caret. Layouts not checked: any other than US and German, and a Mac, where Option changes what comma and period type.

### D80: Standalone SVG (grill, 2026-12-19)

The owner opened a web clipping whose two charts are inline SVG and saw pages of markup. The owner's answers:

- **Scope.** Only an SVG that stands alone, with blank lines around it.
- **Method.** An isolated picture (`<img>`), not elements in the page. Given up for it: selecting the text, and `currentColor` following the theme.
- **Dark themes.** A light card, with the SVG's own colors unchanged. The reported chart's `#333333` text is about 1.7:1 on black.
- **Setting.** `editor.html`, no new one.
- **Timing.** In Phase 9.3, before Phase 10.

Chosen by the agent from existing behavior, not asked: size, caret and press rules, source for an SVG that cannot be drawn, the 200,000 character limit, the minimap box, `data:` over `blob:`, and no way yet to turn the card off for an SVG made for dark pages.

### D79: Minimap shade polish and flush left edge (grill, 2026-12-19)

Planned as P9.3-T83, claims ISC-1468 to ISC-1470 (refines ISC-930 and ISC-938).

- **Hover/drag only with fade.** The viewport shade no longer appears on editor wheel scroll (`data-scrolling` removed); it shows only while hovering (`data-over`) or dragging (`data-dragging`) the minimap with a `120ms ease` opacity fade and sharp (unrounded) corners.
- **Medium transparency.** Owner chose `22%` alpha on dark themes (Dark, Fjord, Monochrome, Moss), `28%` on pure-black Onyx for visibility, `15%` on Light, and `16%` on Sepia (down from `36%`, `20%`, `22%`), keeping the shade visible while dragging even if the pointer moves off the minimap.
- **Flush left edge.** Removed the 4px left margin (`MINIMAP_PAD = 0`) so there is no empty vertical strip on the left side of the minimap.

### D78: Keyboard polish, shared Find bar, Full Screen / Zen, minimap stroke (grill, 2026-12-19)

Settled with the owner in a grill before code, after T78 closed ISC-1454. Planned as P9.3-T79 to P9.3-T82, claims F26 (ISC-1455 to ISC-1467).

- **Keyboard fixed Edit keys (T79).** Reverses T54's inline `nativeKeyNote` description in `KeyboardPanel.vue` back to `'Fixed: the editor handles this key itself.'`. Keeps `nativeKeyNote` on each Edit command and shows it in a delayed `HoverHint` tooltip on the command label (matching `ThemeColors.vue`, wide enough for 2–3 lines) with `cursor-default` on labels. The recording hint stays on one right-aligned line below the shortcut field without changing row or section height.
- **Shared Find bar (T80).** Chose one workbench-level `FindBar` below all split panes (Sublime Text style) over per-pane independent bars or a teleporting bar. Highlights and status bar match count apply to the active pane only; switching panes moves highlights and updates the count. Eliminates cross-pane shared `findSpec` surprises and competing `FIND_COUNT_EVENT` handlers.
- **Full Screen and Zen modes (T81).** `F11` hides only the title bar (keeping sidebar, activity bar, status bar, and `ui.menuBar: visible` menu bar; Compact mode still reveals the menu bar on `Alt+letter`). `Shift+F11` hides title bar, menu bar, sidebar, activity bar, status bar, and all pane tab strips (leaving content areas and pane separators; Find bar stays manually toggled). Direct switching between normal / Full Screen / Zen; `Escape` does not exit either mode.
- **Minimap stroke (T82).** Standardized both `minimap.ts` and `minimapPreview.ts` on Source view's stroke formula (`1px` at 1× DPI) instead of Live Preview/Reading's thicker `glyph` formula (`2px` at 1× DPI).

### D77: Which pane has the focus (brainstorm, 2026-12-18)

The owner used T77 and found the fade right in Dark but too faint in Light and Onyx. Planned as P9.3-T78, claims F25 (ISC-1451 to ISC-1454). No new theme tokens.

- **Stronger fade for every theme, not per theme.** 25% to 50% toward `--tabstrip`. A per-theme number would not reach a theme of the user; a share of the gap does. 50% is a choice: 100% would reach `--tabstrip` itself and blur the pane into its strip. Read as 8-bit pixels, the unfocused page is Onyx `13,13,13` (was `7,7,7` at 25%), Light `236,234,230`, Dark `43,47,54`.
- **Surfaces with their own step.** At 50% the page moves more than the surfaces tuned a step above or below it, so the sticky headings, inline code, table header, code block fill and diagram page fill blend their own token the same way and keep their step. The advisor flagged the sticky band, which sat below the page after the fade; the sweep found the rest.
- **Quiet buttons.** The tab strip buttons of an unfocused pane at 60% opacity, full on hover.
- **Lit tab (removed, 2026-12-19).** A 1px primary ring on the focused pane's selected tab, fading out down the sides. The owner tried it in the real window and did not like it; a softer ring and a glow alone were tried and also rejected. Removed, with ISC-1452 dropped. The fade, the 50% blend and the dimmed buttons stay.

### D76: ActivityBar & inactive pane polish (grill, 2026-12-18)

Settled with the owner in a grill before code, after they verified and closed ISC-1443 for T69–T75. Planned as P9.3-T76 and P9.3-T77, claims F24 (ISC-1444 to ISC-1450). Neither task introduces new theme tokens.

- **ActivityBar (T76):** Remove the left vertical primary-color bar (`before:bg-primary`). Active buttons use `bg-sidebar-accent text-sidebar-accent-foreground` with Lucide `stroke-width="2"` (the grill said `text-foreground`, but `tests/styles/colorPairs.test.ts` requires a fill's partner text token, so the pair stays; Lucide has no heavier icon variants, so stroke width carries the weight); inactive buttons (and all buttons when the sidebar is collapsed) use `text-muted-foreground/60` with `stroke-width="1.75"`.
- **Inactive pane background (T77), as built:** the rules are in `src/styles/panes.css` (not `tokens.css`, which keeps every color function out), each surface blends its own token, and the blend is in `srgb`, because in OKLCH Onyx faded to `rgb(1, 1, 1)`, which is black on screen (see the ISA Decisions row for ISC-1447). Planned as: Derive the inactive pane background by blending `--background` 25% toward `--tabstrip` (`color-mix(in oklch, var(--background) 75%, var(--tabstrip))`), which lifts dark/Onyx themes slightly and shades Light/Sepia slightly in each theme's own hue. Apply it to inactive panes' (`data-active="false"`) active tab and content/editor/gutter backgrounds via scoped CSS rules (never cyclic `--background` self-redefinition). Active pane (`data-active="true"`, including single-pane) and all tab/editor text stay completely unchanged.

### D75: Workbench & search polish (grill, 2026-12-17)

Settled with the owner in a grill before code. Planned as P9.3-T69 to T75, claims F23 (ISC-1424 to ISC-1443).

- **In-file find match colors (T69):** Mute `--find-match` across all 7 built-in themes so `--find-match-active` stands out clearly from non-current matches.
- **Folder search scoping (T70):** Scope to the selected folder only when a folder row is explicitly selected in the sidebar; when a file row is selected (common because `workspace.autoReveal` is on by default), scope to that file's workspace root (`''` for single-root, `./RootName` for multi-root); when nothing is selected, search all roots.
- **Vertical activity strip (T71):** Always-visible icon-only strip on the left edge for Folders, Search, Outline, plus a temporary References icon when `referencesState` is open; delayed right-side `HoverHint` tooltips; clicking the active icon toggles sidebar collapse; keep the titlebar sidebar toggle button; sidebar heading shows only the active panel's name (reserving room for future heading buttons; refines ISC-636).
- **Move active tab shortcuts (T72):** Four directional commands (`Move Tab Left/Right/Up/Down`) defaulting to `Mod+Alt+ArrowLeft/Right/Up/Down`; move into an existing adjacent pane if one exists in that direction, otherwise split in that direction when the current pane has 2+ tabs; no-op on a single-tab pane with no neighbor in that direction.
- **Escape closes Find/Replace from editor (T73):** Pressing Escape inside the editor closes an open Find/Replace bar after higher-priority editor states (multi-selection, image/diagram selection, diagram source editing), keeping focus in the editor.
- **Sticky headings vs. Settings Preset Preview (T74):** Sticky headings intentionally use the code font/size (`--doc-font-code`, `codeSize`); owner confirmed sticky headings are working as intended and skipped that change. Settings Preset Preview (`PresetSpecimen.vue`) is updated to apply user font overrides first and Comfort/Compact density after via `resolveFontMetrics(settings.fonts, preset).effective` and `familyStack` (refines ISC-1211).
- **Theme Sheet color filter reset (T75):** Preserve `Filter colors` in `ThemeSheet.vue` when picking a color and closing `ColorPicker.vue`.

### D74: Follow-up fixes after owner manual verification (P9.3-T68, 2026-12-17)

Owner verified P9.3-T63 to T67 in the real window and reported four items:

- **>10 MB files keep the parser once rendered (ISC-1420; refines ISC-877, ISC-880, ISC-1337, ISC-1414).** Previously, switching a rendered >10 MB tab to Source (`applyView` / `toggleRenderedTab`) discarded the parser (`rendered: false`), and `PaneEditor.#applyMode()` forced `preview = view !== 'source' || rendered`, making colored Source unreachable on >10 MB files. Opening a >10 MB file still starts fast and unparsed with the amber strip, but once explicitly rendered, switching between Live, Reading and Source keeps `rendered: true` so Source gets full coloring and switching back to Live/Reading is instant.
- **Multi-line code blocks uncolored when `editor.coloredMarkdownSource` is off (ISC-1421; refines ISC-1413, ISC-1415).** Previously `tokenHighlight` stayed mounted on Markdown states even in uncolored Source view, leaving fenced code blocks, HTML tags and task markers colored. Uncolored Source now swaps `tokenHighlight` for a minimal monochrome Markdown style (no chromatic `--syntax-*` code colors), matching its minimap, while Live Preview, Reading view and standalone code files keep `--syntax-*`.
- **Distinct link text vs URL hues (ISC-1422; refines ISC-1401).** `--syntax-type` (teal, hue 195) beside `--syntax-link` (blue 235–250, or teal 190 in Moss) was too close. Dark, Onyx, Fjord and Moss now use rose/coral `oklch(0.79 0.12 355)` for `--source-link-text` and Light uses `oklch(0.48 0.14 355)`, keeping >= 90 deg OKLCH hue separation from `--source-link-url` across every chromatic theme; Sepia keeps its teal/brown pair and Monochrome stays chroma 0.
- **Theme Sheet group description (ISC-1423).** `Markdown source` in `ThemeColors.vue` displays a short muted description under its heading stating those colors affect only Source view and do not apply to Live Preview or Reading view.

### D73: Glow-inspired Markdown source view (grill, 2026-12-17)

Settled with the owner in a brainstorm and `/grill-me` interview (saved in global docs at `flitmark/glow-inspired-markdown-source-view-brainstorm.md`). Planned as P9.3-T63 to T67, claims F22 (ISC-1401 to ISC-1419).

- **Scope:** Source view only (`.cm-source-mode`, when the Markdown parser is active). Live Preview and Reading view keep clean, uncolored typography. Large files above the size cutoff (`parser: false`) stay plain text until parsing is opted into.
- **Dedicated token group:** A new `Markdown source` group (`source`) of 11 `--source-*` tokens in `THEME_GROUPS`, `@theme inline`, `THEME_TOKEN_USAGE`, `CONTRAST_PAIRS` and all 7 built-in themes. Built-in themes default them via `var(--syntax-*)` aliases in the Glow Default-style hue mapping so built-ins stay harmonious (and Monochrome stays chroma 0), while custom themes can override them independently in the Theme Editor and older user theme files inherit defaults from their base palette.
- **Default hue mapping (Glow Default-style):** `source-heading` -> `--syntax-function` (blue, bold, uniform monospace size across H1–H6), `source-strong` -> `--syntax-number` (amber, bold), `source-emphasis` -> `--syntax-keyword` (purple, italic), `source-strikethrough` -> `--syntax-comment` (dim, line-through), `source-code` -> `--syntax-string` (green) on `source-code-background` -> `--syntax-code-background` (subtle fill, no border or horizontal padding so monospace columns never shift), `source-link-text` -> `--syntax-type` (teal, shared by `[label]` and `![alt]`), `source-link-url` -> `--syntax-link` (blue, underlined, shared by URLs and image paths), `source-list-marker` -> `--syntax-number` (amber, for `-`, `*`, `+`, `1.`, `[ ]`, `[x]`), `source-quote` -> `--syntax-quote` (muted italic, for `>` and prose), `source-marker` -> `--syntax-marker` (dim, for `#`, `**`, `*`, `~~`, backticks, fences, `[]`, `()`, `!`, `---`, `$`, table `|`).
- **Fenced code & secondary constructs:** Fenced code keeps a flat editor background with existing `--syntax-*` language highlighting and dimmed fences. Table headers use `--source-heading` bold with dimmed pipes; math bodies use `--source-code` with dimmed `$` / `$$` marks; HTML reuses code `--syntax-*` tokens; YAML frontmatter uses `frontmatterEnd(doc)` so it is styled quietly in `--source-marker` instead of Lezer's false Setext-heading highlight.
- **Nesting:** Inner inline styles win everywhere inside headings and blockquotes while keeping heading bold weight.
- **Setting, minimap & Theme Preview:** Controlled by a new Editor setting `editor.coloredMarkdownSource` (default `true`) that switches live between Glow-style `--source-*` colors and minimal monochrome Source highlighting. The Source view minimap syncs with the new colors when the setting is on; Theme Preview is left unchanged for now.
- **Task boundary invariant:** `tests/styles/tokenUse.test.ts` (ISC-499) requires every theme token to have a live reader in `src/`, so T63 adds the 11 tokens and the core Source highlighter together.

### D72: No focus ring anywhere in About or Licenses (T62 follow-up 2)

The owner: no focus rings on any field or link in either dialog.

- **Every ring is removed in the two dialogs**: the "open-source software" and GitHub links, the name and license buttons, the list, the Filter field (its ring and its ring-colored border), its clear button, and both Close buttons (`focus-visible:ring-0`, border kept at the Button's own color). It is done on each element, not with a rule on the dialog, so it stays visible in the class strings and `tests/helpers/focusRings.ts` can check it.
- **The cost is accessibility**: a keyboard user can Tab through these dialogs but sees no mark of where focus is. Enter and Space still work. Tooltips and hover underline are unchanged. The owner chose this; undoing it means putting `focus-visible:ring-2 focus-visible:ring-ring` back on the `LINK` constants, the list and the Filter field, and dropping `focus-visible:ring-0` from the Close buttons.
- **Other dialogs and fields** (Settings, the palette, alert dialogs) keep their rings.
- **About still starts on the dialog** (D71), so Escape works at once and no link is highlighted by default.

### D71: Filter, Close buttons and no first-focus ring (T62 follow-up)

Asked for by the owner after they closed ISC-1396 and ISC-1397.

- **About opens with the focus on the dialog itself** (`@open-auto-focus` focuses the dialog content, which Reka makes focusable), so no control shows a ring before a key is pressed. This replaces the last bullet of D70. Tab still reaches "open-source software", the GitHub link and Close in order.
- **The Licenses dialog keeps Reka's own first focus**, which is now the Filter field, so typing starts at once.
- **One Close button per dialog, at the bottom right, in the shadcn `DialogFooter`** (the same footer look as the other dialogs: muted strip, top rule). The corner X is switched off (`:show-close-button="false"`) so a screen reader finds one "Close", not two. The footer rule is outside the table, so "no borders in the table" still holds.
- **Filter** is the Settings search field (a `Search` icon, a clear button, no native cancel button). It matches every typed word, in any case, anywhere in "name version license", and keeps the alphabetical order. The virtual list uses the filtered rows (`aria-rowcount` follows), jumps to the top when the text changes, and the text is emptied when the dialog closes. When nothing matches the list area stays the same height and says: Nothing matches "…".
- **Escape with text typed in the Filter** closes the dialog (it does not first clear the field).

### D70: About with the icon and the open-source line (T62)

- **The icon is `src-tauri/icons/icon.png`, copied to `src/assets/icon.png`** (512 px, 5.6 KB) and shown at 80 px with rounded corners. It is decorative (`alt=""`). Replacing the app icon later means copying the file again.
- **"Powered by open-source software" sits above the GitHub address.** Only the last two words are the link. Both links are plain text buttons in the accent color with no button chrome.
- **About stays open under Licenses.** Escape closes only the top dialog, so About "shows again" because it never left. The Licenses dialog is given the element that was clicked as the place to return focus to, so it works even when a click does not focus a button.
- **Shortcuts stay held.** `holdShortcuts` counts, so closing Licenses does not release About's hold; a test presses a registered shortcut at each step.
- **First focus.** About opened with focus on "open-source software" (its first control), which showed the focus ring. Changed in D71.

### D69: The Licenses dialog (T61)

- **Own virtual list, not `useVirtualList`.** The plan named VueUse's `useVirtualList`. The outline panel and the file tree already draw only the rows in view with `visibleWindow` and a fixed row height, with a fallback height for a DOM without layout. I used that, so the app has one way to do it and tests run in jsdom without stubbing a VueUse internal. Row height is 28 px, one line.
- **Both columns are links, both in the accent color.** A name opens the software's page, a license opens the license page. They are buttons, not `a` elements, because the address is not the page's to follow; the host command decides.
- **Long text.** A name or license cut off by the column shows its full text in a tooltip (`HoverHint`, only when it is cut). The license column is 14 rem so `0BSD OR MIT OR Apache-2.0` fits.
- **No border anywhere.** The header and rows have none; hover is a tinted row; the scroll area has the page background and a focus ring.
- **Stacking.** The dialog is its own component with its own state (`openLicenses`). T62 opens it from About while About stays open underneath; Escape closes only the top one.
- **`rows` prop for tests only**, defaulting to the real list.

### D68: The third-party software list and the command that opens it (T59, T60)

- **One CSV, built by a script.** `scripts/build-licenses.mjs` merges `pnpm licenses list --prod` (plus `tailwindcss` and `tw-animate-css`, whose CSS ships), `cargo tree -e normal` for the Windows target, and `scripts/licenses-extra.csv` (fonts and icon sets, which no package manager lists) into `src/features/licenses/licenses.csv`: 364 rows. `--check` compares without writing. The project skill `.claude/skills/update-licenses/SKILL.md` says when to run it and what to read afterwards.
- **Judgment calls.** A license written as an `OR` expression links to the page of the first license in it. Only the Windows crate graph is listed; a new platform means rerunning the script for its target. KaTeX's font license is not read separately; the katex row covers it. Rows from the extras file have no version. Extras win over generated rows with the same name and version. A package with no license makes the script exit 1 rather than write `UNKNOWN`.
- **The command trusts the file, not the page.** `open_license_link` embeds the same CSV with `include_str!` and opens an address only when its exact text is in the software or license column and starts with `https://`. No trimming, no case folding, no trailing-slash help. The project page has its own command and is not on the list. `Approved::listed` is `pub(super)`, so only `links::licenses` can build one.
- **The mock host is looser than the command.** It records `https` addresses in `licenseLinksOpened` and refuses other text with `not-allowed`, but it does not check list membership; that is `cargo test licenses`.
- **Line ends.** `.gitattributes` pins both CSV files to LF (`core.autocrlf=true` would turn the working copy CRLF, and `--check` and `include_str!` would then differ from the generated bytes). The TS parser also splits on `\r?\n`, and a test feeds it a CRLF copy.

### D67: Menu motion, menu colors and the maximized strips (T56 to T58)

- **The gap was a fade, not a gap.** A frame sampler in the real window on the build before T56 showed one menu in every frame when the pointer moved from File to Edit: Reka unmounts the old menu and mounts the new one together. What the owner sees is the new menu starting at opacity 0 with a 95% zoom and reaching 1 about 100 ms later. ISC-1380 was refined to say the new menu is fully opaque in its first frame (it failed before and passes now).
- **Motion is off in two shadcn files only.** `MenubarContent.vue` and `MenubarSubContent.vue` lose the `animate-*`, `fade-*`, `zoom-*`, `slide-*` and `duration-*` classes. Context menus, dropdowns, selects and dialogs keep theirs (the owner named the main menu). A test fails if a motion class comes back.
- **The row is the dropdown's color.** `AppShell.vue` gives the visible row `bg-popover text-popover-foreground`; no new token. The trigger classes (`MENU_TRIGGER_CLASS`) no longer set `text-titlebar-foreground`, so the names take the text color of whatever holds the bar: the title bar in compact mode, the row in visible mode. In Dark the row sits between the title bar (0.18) and the tab strip (0.36); in Light and Sepia it is the lightest of the three.
- **Sepia's popover is `#faf2dd`**, the average of the page `#fdf6e3` and the sidebar `#f7eed7`, for every popover surface in Sepia (menus, dialogs, selects, tooltips, sheets). `--card` stays `#fffaf0`. Contrast of the text on it is above 7:1.
- **Maximized strips.** `PaneView.vue` computes whether another pane is maximized and tells `TabStrip.vue` and `EditorHost.vue` (`switcherHidden`), so both switcher positions disappear in the small panes, side by side or stacked, and come back on restore.
- **ISC-1383 moved to the real window.** It said `pnpm dev`; the real window shows the same page with the real renderer, so the evidence is there (Sepia, Dark, Light) and the claim and its row say so.

### D66: Keyboard texts and recent paths (T54, T55)

- **The note lives with the command.** `Command.nativeKeyNote` holds each Edit command's sentence; `KeyboardPanel.vue` shows it with "The key is fixed." So the registry stays the one source and a seventh native key would need a note of its own.
- **Only claims the tests back.** Each sentence is pinned: Copy and Cut with nothing selected take the whole line (`editCommands.test.ts`), Undo and Redo use the document's history, so every tab of that document shares it (not only linked tabs), and a picture pastes only with the key.
- **The path decides the separator.** ISC-1378 was written as "the OS's separator", but the page cannot tell Windows from Linux (`detectPlatform` knows Mac or other) and a backslash is a legal character in a Linux file name. `withOsSeparators` reads the path: a drive letter or `\\` makes it a Windows path shown with `\` only; any other path is shown as written. ISC-1378 is refined (ISA Decisions).
- **The bug was the join.** `MenuItems.vue` built the tooltip as `${detail}/${label}` on a path that was all backslashes. The model now carries the whole path as `hint` (and a normalized `detail` for the visible folder), and the template shows `hint` unchanged. A DOM test hovers a real recent row and reads the tooltip.
- **The mock host's recent paths** (`C:/notes`) now show with `\` in `pnpm dev`, since they look like Windows paths.

### D65: Menus that do not fit fold into "…" (T53)

- **The bar fills its room and owns the filler.** `MenuBar.vue` is `flex-1 min-w-0 overflow-hidden` with the drag filler inside it, so the title bar and the visible row no longer add one. The room is the bar's own box, which no name can widen, so a fold cannot change the width it is measured against and there is no loop (the advisor's point: a ResizeObserver on a bar that sizes to its content would not see room grow).
- **A hidden ruler.** A copy of the eight names and of `…`, with the trigger classes (`MENU_TRIGGER_CLASS`), is read once at mount and again only when it resizes, which is how a new font or interface size reaches it. A folded name still has a width. Checked live: at 410 px in the visible row, Interface size 16 folded Tools and Help and 13 brought them back, with no reopen.
- **`fitCount`** (`menuFit.ts`): all names when they fit or when nothing is measured (width 0, as in jsdom), else as many from the left as leave room for `…`, never fewer than one.
- **`…` is one Reka menu** whose content lists the folded menus as submenus with their Alt letters, so Left and Right (with `loop`) treat it as one, and a letter in `…` opens its submenu through the same code as in a dropdown. Its trigger has the label "More menus" and no tooltip (a tooltip trigger overwrites the open state, as in D63).
- **Alt+letter of a folded menu.** `openMenuName` is that menu's name, and Reka is told `…` is open. When `…` was shut, the submenu is opened after `…` has taken the focus (`@open-auto-focus`): opened before, it closed again as the focus moved (found by a failing test). When `…` is open, it opens at once.
- **A resize while a menu is open** keeps it open: a menu that becomes folded stays open as a submenu of `…`, and one that comes back to the bar opens there.
- **ISC-1375 refined** (ISA Decisions). In the visible row at 480 px all eight names fit (383 px at 13, 435 px at 16), so `…` does not show; it shows in the compact bar at 480 px and in the visible row at 320 CSS px (zoom 150). The plan's "File and `…` show at 480 in both modes" was about the compact bar.
- **Probes moved** to `tests/shell/menuOverflow.test.ts` (the plan said `menuBar.test.ts`; the stubbed layout and ResizeObserver would have loaded the 25 other tests there). Same claims.
- **Not done.** At 320 CSS px the Help submenu opens to the left and covers its own row in `…` (Reka flips it); at 480 in the compact bar the two sit side by side. After Alt+H, moving the mouse to Tools inside `…` leaves `openMenuName` at Help, so a second Alt+H closes the bar instead of showing Help. When Alt+letter opens a compact bar at the narrowest width, the first render has all names and the fold follows in the same tick.

### D64: The visible menu bar row (T52)

- **Two questions, two values.** `openMenuName` says which menu is open. `menuBarVisible` (the setting) says whether the bar is a row. The compact swap is `menuOpen && !menuBarVisible`. The refresh watcher, the focus rules and the blur close stay on `menuOpen`.
- **The row.** `AppShell` draws `MenuBar.vue` between the title bar and the sidebar and panes, 1.75rem high (`--spacing-menubar`, 28 px). It does not follow the interface font size: measured 28 px at 13 and at 16, like the 2rem title bar it is tied to the 16 px root, and the names still fit at 16, on the title bar's own colors, with a drag filler so the empty part of the row moves the window like the title bar does.
- **No hamburger in the row mode**, and the title bar is as it was before T51: sidebar button, file name, gear, controls.
- **Opening on the row itself.** A press or a key on a name opens a menu without going through the button or a shortcut, so `MenuBar.vue` tells the focus rules where it began (`openedInRow`): after a press, what had the focus (so the editor gets it when the menu closes); after a key on a name, that name.
- **Changing the setting** puts an open menu away, since its bar is about to move.
- **Not a tab stop.** Measured: all eight names have `tabindex` -1 (Reka's roving focus), so Tab skips the row, as it skips the title bar's buttons. Keys reach it through Ctrl+. and Alt+letter. I first wrote that it was a tab stop; that was wrong.
- **ISC-1370's probe moved** from `menuBar.test.ts` to `tests/shell/menuShell.test.ts`, because the claim needs the whole shell (the D61 precedent). Same claim, a different file, so no `refined:` row.
- **Not done:** the Escape at top level in the row does not move the focus to the row's first name, as some menu bars do; it returns to what had the focus, as the compact bar does.

### D63: The compact menu bar (T51)

- **The shadcn Menubar, mounted by the title bar.** `MenuBar.vue` is drawn only while a menu is open, in place of the sidebar button and the file name, with a drag filler after it; the hamburger stays at the left, pressed, and the gear and window controls stay. `openMenuName` says which menu is open (empty: the bar is away), so T52 can keep "the bar shows" apart from "which menu is open".
- **Added `pnpm ui:add menubar`**, with one `FIXES` entry in `scripts/ui-add.mjs` (its trigger hover fill had no paired text color).
- **Alt+letter lives in the keyboard layer**, after the commands: a command a user binds to Alt+V wins, and Shift, Ctrl, Meta, AltGr, a repeat and a held dialog keep it from opening a menu. A lone Alt press does nothing.
- **Every way in looks again.** One watcher on `menuOpen` runs the refresh (recent lists, developer tools, missing file) and makes the model again, so Ctrl+. and Alt+letter do what the button did.
- **Letters.** In an open menu a letter is taken in the capture phase: it runs the item, opens the submenu, or does nothing for a letter no row has, and Reka's own typeahead is switched off by taking the event.
- **Focus.** After a key opened the bar, closing gives the focus back to what had it (ISC-1041); after the mouse it goes to the editor. It is placed only when the bar is gone: Reka reports a close for the menu it leaves on every switch, and placing the focus then dismissed the next menu (found in the real window, not in jsdom or `pnpm dev`). A picker or dialog a pick opens keeps the focus, and gives it back to where the bar was opened from (`pickerOrigin`).
- **The hamburger remembers its press.** The menu closes itself on a press outside it, before the click, so the button decided from the state at the press: it puts the bar away when it showed, and does not open it again. The exclusion I first wrote for the press on the button did not take effect and is gone.
- **A resting pointer picks nothing.** For 250 ms after a key opens the bar, pointer enter and move over it are ignored: the page lays out under a pointer that has not moved, and the browser reports it entering the name beneath.
- **Rows.** `MenuRow.vue` draws one item. Only a row with a hint (a recent file's folder) sits in a tooltip: a tooltip trigger on every row overwrote the row's `data-state`.
- **Old dropdown gone.** `menuEntries.ts` and its test are deleted; `recent.test.ts` and `readingToggle.test.ts` read the model. The window losing the focus closes the bar.

### D62: The menu model (T50)

- **A second list beside the old one.** The old dropdown still draws `menuEntries.ts`, so the new model lives in `menuModel.ts` and both exist until T51 replaces the dropdown and deletes the old file. The plan said the file "becomes" the model; the dropdown could not be drawn from it (no nested submenus, no menus). The tests that read one item or its state (keybindings, devtools, settingToggles, goToLine) moved to the model now. `menuEntries.test.ts`, `recent.test.ts` and `readingToggle.test.ts` read the dropdown's shape and move or go in T51.
- **Clear Recent is the command.** The Open Recent submenu ends with the command `file.clearRecent`, so it is placed once like every command. The old one-off item `recent.clear` is gone from the model. The item is greyed out while there are no recent files or folders, as before; the command itself stays enabled, because the lists are read from the host only when the menu opens, so an `enabled` on the command would grey it in the palette until the menu had been opened once.
- **`Command.menuTitle`** for 23 commands (the 22 below, and "Switch Theme...", which keeps D59's ellipsis): the toggles ("Word Wrap", "Math", "Developer Tools"), "Sidebar", "Outline", "Reading View", "Raw Source", "Back", "Forward", "Command Palette...", "Settings", "settings.json", "keybindings.json", "Reveal Active File". The palette and the Keyboard page keep `title`.
- **Checkmarks follow `state`.** Fifteen commands have one: the twelve settings toggles, Reading View, and two that got one here, Sidebar (`sidebarVisible`) and Raw Source (on while the active tab shows source; a tab above the size limit that is not rendered yet counts as source, as in the view switcher, which `switcherView` already says). D59 asked for a checkmark on every toggle, so this is not optional. The side effect is that the palette now shows On or Off beside Toggle Sidebar and Toggle Raw Source, like every other "Toggle ..." row.
- **Letters.** Menus F, E, i (Find), V, G, o (Format), T, H. Items: overrides first (Save S, Save As A at the A of "As", Exit X, Copy C, Paste P), then each row takes the best free letter of its label: the initials of its words (not two-letter words such as "to" and "in"), then the other letters in order. A row left with none asks the row holding a letter to move to another of its own, so View's Reset Zoom gets one although Zoom, Reset and Rendering all take theirs first. The result for File, for example, is New File N, Open O, Open Folder F, Open Recent R, Save S, Save As A, Revert File E, Rename M, Close Tab C, Close All L, Exit X. Recent files get no letter (their label is a file name); neither do separators and headings.
- **Coverage is a function.** `menuCoverage(commandIds, layoutIds, exceptions)` returns the unplaced, unknown and repeated ids; the real layout is checked against the real registry, and the function against made-up ones, so the test cannot pass by never failing.
- **The three exceptions** stay Open Menu (a menu item for it would open the menu it is in), Cycle Tabs and Cycle Tabs Backward (they need Ctrl held).

### D61: The Help commands (T49)

- **One fixed address.** `open_project_page` takes no argument. The GitHub address is a constant in Rust (`links::guard::PROJECT_PAGE`) and reaches the system only as an `Approved` value, as every external link does. The page cannot make the command open anything else, and no Markdown content reaches it.
- **The version is the host's.** `app_version` reads Tauri's package info (the `version` in tauri.conf.json, now equal to package.json's). The About dialog shows an ellipsis until it arrives. The mock host says the package.json version, and a test keeps them equal.
- **License text is a constant** ("MIT", as package.json and the LICENSE file say; a test checks package.json). A dialog that read the file at run time would add a command for one word.
- **Open Config Folder** makes settings.json first (`SettingsStore::ensure_file`) so the folder is never missing, then shows the folder with the existing `show_folder`. Any other file in the folder is the owner's to see.
- **shadcn Dialog added** with `pnpm ui:add dialog`. Its overlay used `bg-black` (banned outside the style tokens) and the unused scroll variant a hover fill with no paired text color. `scripts/ui-add.mjs` fixes both on every add, like the alert dialog's overlay: the page background at 60%. The add also rewrote the Button files, which were put back.
- **Focus.** The dialog takes the focus when it opens (on the link button, the first thing it holds) and gives it back to the element that had it. When a palette row opened it, that element is the palette's box, which is gone; `pickerOrigin()` in the palette state gives the editor the palette was opened from instead.
- **Shortcuts held** while it is open (`holdShortcuts`), as for the delete dialogs.
- **No shortcut.** The three Help commands have no default key. Keyboard Shortcuts could take F1 later; not asked for.
- **Not done:** the link click in the real window (it would start a browser on the owner's desktop). The Rust test and the mock test cover the fixed address.

### D60: The Edit commands (T48)

Choices the plan left open, and what the spike found.

- **Spike: paste.** The page cannot read the clipboard quietly. On the real origin (`http://tauri.localhost`, release build) `navigator.clipboard.readText()` opens a WebView2 permission prompt, "See text and images copied to the clipboard", Block or Allow, and the promise waits for it. In the dev origin it is refused at once (`NotAllowedError: Read permission denied`). So Paste reads through Rust: `clipboard_read_text`, `CF_UNICODETEXT`, behind `Platform::read_clipboard_text` (other systems say it is not available). The call opens the clipboard with up to 10 tries 10 ms apart, since another program may hold it. An image or nothing gives null, and Paste does nothing; Ctrl+V still pastes images.
- **Paste goes through the editor.** The text arrives as a `paste` event with a `DataTransfer` fired at the editor, so the pasted-address rule, the line breaks and the history entry are Ctrl+V's own code. A check in the real window: the persisted buffer (text and endings) of a palette Paste equals a real Ctrl+V's for CRLF plus Unicode, LF only and 1.3 MB of text.
- **Cut and Copy ask the browser.** `document.execCommand('cut' | 'copy')` fires the browser's own event at the editor, so `sourceCopy`, the reading view's copy and the image selection's copy run as for the key, and a copy with only a caret copies the line, the same text as Ctrl+C (checked in the real window). The clipboard API would skip those handlers. `execCommand` is deprecated but is the only call that fires the event from a menu.
- **`nativeKey`, a new command field.** The plan said the registry "shows the keys as labels but does not take them". That became `nativeKey` on `Command`: shown by `shortcutLabel` and `defaultShortcutLabel`, never in the bindings, so `commandForEvent` finds nothing for the six presses. Not with `keybinding`. It also holds the key against others: a `keybindings.json` entry that wants Ctrl+C for another command, or any entry for an Edit command, is set aside with a notice, and the command keeps what it had. The recorder on the Keyboard page says "Ctrl+C is used by Copy, which cannot give it up" and offers no Replace. The six rows show their key as text, not a button, with "Fixed: the editor handles this key itself.". The keybindings.json template leaves them out, since the file cannot change them.
- **Enabled state.** All six need an editor on the active tab. Cut, Paste, Undo and Redo also need a document that is not read-only, so they are off in reading view and in a file opened read-only. Undo and Redo also need history to step: `Document.canUndo()` and `canRedo()` read the master's `undoDepth` and `redoDepth`. The state is read when a menu or the palette opens, not live.
- **Focus.** Each command puts the focus back in the editor first, so the browser's cut and copy events reach it and not the palette's box. In reading view it only moves the focus (`contentDOM.focus({ preventScroll: true })`), because `view.focus()` would replace the page's selection with the editor's hidden caret, and Copy must copy what is selected on the page.
- **Reading view and the palette (found in the real window).** While the palette's box has the focus, the page's selection reads as empty; it comes back once the palette has closed. Copy from the palette copied nothing until it was made to wait (up to 400 ms, polling every 20 ms) for a non-empty selection before it asks the browser. Select All then Copy gave the whole page. A menu click (T51) does not take the selection, so it does not wait.
- **Redo is Ctrl+Y**, as planned. Ctrl+Shift+Z still redoes in the editor on Mac and Linux only.
- **Real window, files.** The native Open dialog could not be driven, so the real app was started on a seeded `session.json` (the tabs and the grants of four files). Palette Paste and a real Ctrl+V into twin files, saved with Ctrl+S, gave equal SHA-256, with the files' CRLF and mixed endings kept (ISC-1350).
- **Not done.** No menu yet: the commands are in the palette and the Keyboard page until T50.

### D59: The menu bar (T48 to T53)

Decided with the owner in a grill on 2026-12-16, before any code. The owner showed two recordings: WebStorm's hamburger that turns into a menu bar in the title bar, and Sublime Text's menu row that is always on.

- **WebStorm style by default.** It costs no height and the title bar already has the room (its only flexible content is the file name). Sublime's row is the setting `ui.menuBar: "visible"`, drawn below the title bar and above the pane strips. The old dropdown goes.
- **Everything is in a menu.** Every registered command sits in exactly one menu, enforced by a test. Exceptions: Open Menu, Cycle Tabs and Cycle Tabs Backward (the last two need the held modifier). Show Command Palette is in Tools.
- **Edit basics become commands.** Undo, Redo, Cut, Copy, Paste and Select All get registry entries, so the menu, the palette and the Keyboard page show them.
- **Help.** Keyboard Shortcuts, Open Config Folder and About Flitmark (version, GitHub link, license). Check for Updates waits for Phase 10.
- **Layout.** `—` is a separator.
  - File: New File, Open…, Open Folder…, Open Recent ▸ (Clear Recent inside) — Save, Save As…, Revert File, Rename… — Close Tab, Close All — Exit
  - Edit: Undo, Redo — Cut, Copy, Paste — Select All
  - Find: Find…, Replace…, Find Next, Find Previous — Search in Folders…, Find File References
  - View: Sidebar, Outline — Reading View, Raw Source — Split Right, Split Down — Word Wrap, Line Numbers, Minimap, Sticky Headings, Limit Content Width, Reveal Active File — Rendering ▸ (Math, Mermaid, Mermaid Live Preview, Center Diagrams, HTML) — Zoom In, Zoom Out, Reset Zoom — Switch Theme…
  - Go: Go to File…, Go to Line… — Back, Forward — Next Tab, Previous Tab — Focus Sidebar
  - Format: Bold, Italic, Strikethrough, Inline Code, Insert Link — Raise Heading, Lower Heading
  - Tools: Command Palette…, Settings, settings.json, keybindings.json — Developer Tools
  - Help: Keyboard Shortcuts, Open Config Folder — About Flitmark
- **Toggles.** A checkmark and a menu title without "Toggle"; the palette keeps "Toggle …" and On/Off.
- **Keys.** Ctrl+. opens the bar with File open. Alt+F, E, I, V, G, O, T, H open their menu (Find is f**i**nd and Format is f**o**rmat, as Sublime does for Find). Left and Right move between menus, and hover switches once one is open. Mnemonic letters are underlined whenever the bar shows, as WebStorm does (the owner corrected my "only while Alt is held"). Items get letters too: the first free letter of the label, with overrides where a standard one exists (Save S, Save As A, Exit x).
- **Narrow windows.** Menus that do not fit fold into a trailing `…` menu, in both modes. The window can be 480 px wide.
- **Owner checks.** Each task but T50 ends with one `manual` claim in the real window.
- **Chosen while drafting, approved by the owner.** A click on the hamburger opens the bar with File open, the same as Ctrl+. (WebStorm shows the bar with no menu open; one click fewer here). The hamburger stays at the left, pressed, while the bar shows.
- **Found while drafting, approved by the owner the same day.** Today the editor's keys feed the browser's `paste` and `copy` events (`editor/paste.ts` pastes images and text there). If the registry took Ctrl+V, those events would never fire. Drafted as: the six keys stay native and the commands run from the menu and the palette only, so the Keyboard page shows them with fixed keys. This narrows the "rebindable" of Q3. Redo is Ctrl+Y, the key the editor uses on Windows today, not Ctrl+Shift+Z.

### D58: Switcher look and a slow reveal (T46, T47)

Owner findings after T45.

- **Colors.** The current view icon is the tab text color, the same as `+` and `∨`; the others are that color at half strength (`text-tab-foreground/50`) and go to `text-foreground` on hover. No icon is primary. Half strength is a first value: the owner can change one class.
- **Separators.** The strip's and the open pill's use `tab-separator`, the token the tabs' own separators use: 0.44 against the border's 0.33 in Dark, 0.8 against 0.88 in Light, so lighter on dark themes and darker on light ones with no new token.
- **Pill border.** `border-handle`, the pane dividers' color, as asked. In Dark it is 0.37 against the pill fill's 0.36, so it shows against the editor around the pill, not against the pill itself.
- **`+` and `∨`.** No hover background and none while the menu is open; a text color change to `foreground` instead, as the view icons have. The `∨` button keeps that color while its menu is open.
- **Slow Ctrl+PageDown with the sidebar open (T47).** Measured, not guessed: in the mock host with the sidebar open, a step cost 8 ms more at the median and 20 ms more at p95 with auto-reveal on than off, up to 64 ms; a held key steps every 33 ms, so on a real tree and a slower WebView the steps queue. The reveal (select, scroll request, redraw of the rows) is the cost, and every step ran it. `startAutoReveal(delayMs = 100)` now waits for the active file (or the open folders) to stay put for 100 ms and reveals once; 0 reveals at once, as the older tests do. Debounce, not a fixed delay: a fixed delay would still run one reveal per step. Pure trailing, not leading plus trailing: a leading reveal would put its cost on the first step of the run. A tab click shows its row 100 ms later. Not measured in the real window.
- **Not done.** Making the reveal itself cheaper (a scroll request that scans every row with `samePath`, a new selection map per step) is left alone: with the wait it runs once per stop, and an owner who still sees lag on a very large tree should say so.

### D57: The Markdown view switcher (T44, T45)

Decided with the owner in a grill before any code.

- **Three views in the UI.** Live, reading and source each get an icon (Pencil, Glasses, CodeXml), so raw source is no longer reachable only by Ctrl+E and the palette.
- **Place.** By default in each pane's tab strip, before `+` and `∨` with a subtle separator: it never covers text, the minimap or sticky headings. The floating place of today stays as an option (`ui.markdownViewSwitcher`, "Markdown view switcher", Tab strip / Floating). Floating in the minimap's top area was not taken.
- **Look.** Tab strip: all three icons always, no chrome, the size of `+`, the current in the primary color, hover changes only the icon color. Floating: the owner's hover-expand idea, a rounded filled pill with the current icon that grows to the left; showing all three there would cover more text. The 35 px circle goes.
- **Ctrl+click.** Works for all three views. On a linked tab it switches the partner to the clicked view and focuses it, so links stay one to one; on the current view's icon it only shows the partner. A click on the current icon does nothing.
- **Large files.** Unrendered text above the size limit counts as source; live renders it as Ctrl+E does.
- **Keys.** Ctrl+R and Ctrl+E unchanged; no new shortcut for live. Hints show the key that reaches each view from where the tab is, and none when no single key does (reading that came from source, to live).
- **Shown on** Markdown tabs only, in every pane.
- **Order (after T45, owner).** Source is always the first icon, in the tab strip and in the pill: source, live, reading. In the pill the first button has no separator on its left, so the order only shows when it is open.
- **Built (T45).** The setting is a `choice` row with `segmented: true`, drawn as the button group (`ChoiceGroup`) with a `data-choice-ui.markdownViewSwitcher` attribute on each button. `ViewSwitcher.vue` replaced `ViewToggle.vue`; the tab strip variant is drawn by `TabStrip.vue` for its active Markdown tab, the floating one by `EditorHost.vue`. The floating pill folds the two other icons with `max-w-0` and opacity and opens them on `group-hover` or `group-focus-within`; its separators are a left border on every button but the first, shown only when open. Hints: the key line is `Press <key>`, from `viewKeyFor` and the bindings; the Ctrl+click line is `Ctrl+click to open to the right` for an unlinked tab, `Ctrl+click to show it in the linked tab` for a linked one, and `Ctrl+click to show the linked tab` on a linked tab's current view, so the hint never promises a pane the click will not open. `beforeReading` in the store is reactive for the live key's hint. The real-browser check used the T3 preview browser, because `agent-browser` hung on every command here. ISC-1344, the owner's look in the real window, is open.
- **Built (T44).** A large file is never in the view `source`: its source is live not rendered, as Toggle Raw Source leaves it, so `switcherView` reads that as source and `applyView` sets it (live renders it, source unrenders it), and Ctrl+E from a picked source renders, as before. Ctrl+click on the current view's icon opens nothing on an unlinked tab, so ISC-1334's probe row, which asked the source icon of an unrendered large tab to open a source tab, was changed to the icons that are not current (a refined: row in `ISA.md`). The new tab of a Ctrl+click is put in its view by `applyView`, which remembers nothing for Ctrl+R, as the old code did; only a click on the reading icon goes through Toggle Reading View. The interim view button (until T45) passes the other of live and reading.

### D56: The rule on the caret line, and the height of a changed row (T42, T43, planned)

Decided with the owner in a grill before any code.

- **Rule source.** With the caret or a selection on a horizontal rule's line, the source shows alone: no rule line under it. Other rules are unchanged.
- **1px.** The caret line keeps a transparent 1px bottom border, so the text below does not move by 1px as the caret comes and goes.
- **Reset icon.** It keeps its 24px click target and takes back the 4px it is taller than the label line with a negative vertical margin. Shrinking the button to 20px was the other choice and was not taken.
- **Scope.** `SettingRow.vue` first, which covers the theme Sheet rows; then the font preset and theme color reset icons are measured, and fixed in the same task if they shift too.
- **Checks.** jsdom has no layout, so tests pin the classes; the heights are read in a real browser before and after.
- **Result (built).** The rule: `cm-md-hr-source`, the same 28.19px as the rule line in the page. The row: 85px, 89px changed, 85px after the fix. The theme Sheet's color row (`ThemeColors.vue`) had the same 4px (72px, 76px with its Reset) and got the same `-my-0.5`; the font preset rows have no conditional reset icon, and the two-field row in `SettingsView.vue` already has a fixed `h-6` line. The inline row (Sheet switch) was 105px in every state. The rule line is also drawn in the minimap (`minimapPreview.ts`), through the same class, so it drops with the caret there too (read from the code: `scanPreview` takes the selection; not looked at in the browser).

### D55: The Pierre file icons and the tab icons (T40, T41)

Decided with the owner in a grill before any code.

- **Source.** T3 Code draws its file icons with `@pierre/trees` ("complete" set, Pierre VS Code Icons) and colors them by a table of light and dark values. We take the same drawings, once, into the committed sprite; the package is a tool for the script and not a dependency (it needs Preact at run time).
- **No switch between sets.** Material is replaced. Git is the way back.
- **Folders.** The first look at the package said it had no folder drawing; it has `folder` and `folder-open`. The owner's rule was to use them if they exist, so folder rows got them. After seeing them the owner took them out of the sidebar (the chevron alone, as in T3 Code) and kept the folder icon in Ctrl+P. The tree rows then lost the spacer before a file icon, so the icon sits in the chevron's column and names line up; the chevron is 16 px like the icons. `folder-open` is no longer in the sprite.
- **Light and dark.** There is no per-theme flag to add: every theme sets `color-scheme` on the root, so `light-dark()` does it, and a custom theme gets the scheme of its base palette.
- **Hues.** 13 named hues, from the colors T3 Code uses. T3 Code lists the git icon with the lighter orange first, where every other icon lists light then dark, so it looks swapped (not checked against its source); we use the vermilion pair of the other icons of that color.
- **Types with no icon.** Audio, `.exe`, `.dll`, `.lock` and plain config files get the default icon. The video extensions are our own list (T3 Code takes its list from a shared module we do not have).
- **Tab icons.** Only a tab of a file has one; icons stay in color on tabs that are not active; the key is `ui.tabFileIcons` because there is no `tabs.*` group.
- **A slip.** Running `vitest` through `pnpm test:web -- <file>` runs the whole suite; use `npx vitest run <file>` for one.

### D54: Auto-reveal of the active tab (T38)

Decided with the owner in an interview before any code; built and closed after.

- **Model.** VS Code's `explorer.autoReveal` is on by default (`true`; `false` and `focusNoScroll` also exist). Ours is a switch, `workspace.autoReveal`, default on. A no-scroll value is left out until someone asks for it.
- **Triggers.** Every change of the active file in the focused pane, a restored session included, so the tree is already on the file when the sidebar is opened.
- **Quiet.** It never shows or switches the sidebar and never takes keyboard focus. It says nothing for a file with no row (outside the folders, hidden by name, untitled): a tab click did not ask for a reveal, unlike the menu item, which keeps its warning.
- **Tree state.** It opens only the folders above the file, replaces the tree selection and skips during a rename or a drag. It does not collapse other folders (VS Code has a separate setting for that).
- **Not verified.** What VS Code does when its Explorer is hidden was not checked in its source; the choice above is ours.
- **The scroll request (built).** It was heard only by a drawn tree, and the sidebar draws none while hidden or on Outline or Search, so the store keeps the last request made then and the tree meets it as it is drawn. The older callers, which wait a tick after showing the sidebar, are unchanged.
- **Race (built).** Each reveal takes a ticket and a later one ends an earlier one still listing folders, so two quick switches end on the second file. A rename box or drag that begins during the listing also ends it.
- **Turning the setting on (built).** It reveals nothing until the next change of tab; the watcher reads the setting when it runs and does not watch it.
- **Where it lives (built).** `workbench/autoReveal.ts` is the watcher, started in `App.vue` after the session is restored; `autoRevealPath` is in `features/tree/store.ts` beside `revealPath`. It is not `revealPath`, which the menu items use and which shows the sidebar and warns.
- **A choice in the tree ends a pending reveal (built).** The ticket is also bumped by `select`, so a row the user chooses, or a menu Reveal, while an auto-reveal is still listing folders is not overwritten when the listing ends. Found by the advisor review.
- **Startup (built).** The watcher runs once at start, after the session is restored, and lists the folders above the active file. It is on the startup path, which the phase's "Settings is not on the startup path" note does not cover: rerun `pnpm perf` startup at phase end (ISC-4).
- **Break tests (built).** Fifteen mutations each failed a test and were put back: the setting ignored, the rename and drag guards, the ticket, the kept scroll, the selection added to and not replaced, the roots not watched, hidden files revealed, the sidebar shown, the default off, the tree not meeting the missed scroll, not saying it is drawn or gone, a drag not reported or its end not reported, and a user choice not ending a pending reveal. The first quick-switch test did not catch the ticket taken out, since the folders were already listed; a switch to a file with unlisted folders does. The first tests drove the store only, so the three `FileTree.vue` hooks passed when removed; `autoRevealTree.test.ts` mounts the tree and catches them.

### D53: Choices the plan left open (T36 and T37)

- **Start from (T36).** The values are `current`, a built-in id or `system`, and `user:` plus the file name for a user's theme (`START_FROM_USER` in `store.ts`), so a user theme called "current" cannot be taken for the theme in use. `StartFrom` is a plain string now. The list is "The theme in use" and then every theme from `themeChoices` sorted by name, ignoring case, so System and the user's themes are in it (they were not before: only the seven built-ins were). A new theme starts from the colors the theme in force shows, which is Dark only while Dark is in force; a theme that cannot be read falls back to what is on screen, as "The theme in use" always did.
- **Footer (T37).** Three states by the width of the card (the card is the container). From 19rem a grid of `1fr auto 1fr`: the outer columns are equal, so the squares are at the exact middle of the card. From 14rem a grid of the name's own width (it may shrink to nothing), the squares' column (at least the squares, else the rest) and the action, with the squares centered in their column: they are in the room the name leaves, with the same room on each side of them between the name with its lock and the action, and a long name shrinks first. Under 14rem the squares are hidden and the name has the footer. 14rem is where the longest built-in name (Monochrome with its lock, about 101px), five squares (72px), the action (24px) and the padding and gaps (about 24px) fit: 221px, under the 241px of the narrowest three-column card. Two earlier tries are recorded because they went wrong: one two-state version with the threshold at 14rem and equal outer columns cut "System" and "Monochrome" to "Syst..." and "Mono..." at 241px, and the same with the threshold at 19rem hid the squares on every card but those of 314 and 320px; the advisor asked for the middle state both times. To make 19rem hold with a margin the footer's side padding is 8px (it was 10), the squares are 3px apart (4) and the lock sits 6px from the name (8). The squares are not at the exact middle of the cards of 14 to 19rem, and they sit at different places on cards with names of different lengths there; if the owner wants them aligned on every card, the price is hiding them under 19rem. A user's long name is cut with an ellipsis at any width.
- **Tooltip (T37).** The name's tooltip shows only when the name is cut off (`when-truncated`, as the font presets and the tabs do), so a short name shows none. Asking for "the full name on hover" for a name that is already whole would repeat the text under it.
- **Renaming and unreadable cards (T37).** They keep two columns and no squares: the name field needs the footer, and an unreadable card has nothing to paint.
- **Break tests (T36, T37).** Ten mutations each failed a test and were put back: no exact-middle step, no step of the room the name leaves, the tooltip always on, squares always shown, squares kept while renaming, the draft starting from Dark (two ways), unsorted options, and no `user:` prefix. The first try of "starts from Dark" changed only the color source and passed, because Dark was in force in every test; a test with Zed in force was added.

### D52: Choices the plan left open (T32 to T35)

- **Alphabetical (T32).** "In alphabetical order (by their name)" is read as the whole list, so the built-in presets and the user's are mixed by name, ignoring case, and System sits after Modern instead of first. If the owner wants the built-ins together at the top, it is a one-line change in `allFontPresets`.
- **Menus (T32).** Items are lucide icons: palette (Edit colors), refresh (Update from current), copy (Duplicate), pencil (Rename), open folder (Show in folder), trash (Delete). The data attribute of the preset item is `show-folder` now. Show in folder sits before a separator and Delete in both menus (the preset menu already had that order), and an unreadable theme, whose menu is only Delete, has no separator. The first drawn menus were too narrow ("Show in folder" wrapped and the theme menu scrolled), so the theme menu has `min-w-40` and the preset menu `min-w-44`.
- **Lock on theme cards (T33).** Built-in cards and the System card both get it, like the presets (System is a preset with a lock too); user cards and unreadable ones do not.
- **Zoom (T34).** `ui.zoom`, not `view.zoom`: it is a setting of the window's interface, beside the interface font and size, and the `view` section would have held one key. With Zoom in Interface the Window group is empty, so it is gone and the theme cards close the page again (the move of T31 is undone; D51's order of groups is now Interface, Fonts, Themes). There is no migration: a `view.zoom` already in someone's settings.json is an unknown key and is ignored, so that value is lost once (checked by a test: no problem is recorded). The owner's own file, if it has the key, needs it renamed by hand to keep a zoom other than 100.
- **Outline (T35).** 3px for both, at the offsets they had (2px for a preset row, 4px for a card). The preset list's padding (8px) and the card grid's (8px) still clear the outline plus offset.

### D51: Choices the plan left open (T28 to T31)

- **Presets (T28).** The three the owner picked from the page are Almanac (Fraunces / Literata / Red Hat Mono, 18px / 1.65), Blueprint (Space Grotesk / IBM Plex Sans / Geist Mono, 17px / 1.6) and Gazette (Playfair Display / Source Sans 3 / Source Code Pro, 18px / 1.6), each with code at 14px / 1.5, the shared heading scale and an inline code scale of 0.9, placed after Journal. The sizes are the page's. Nine Fontsource variable packages were added (`pnpm add`), and the italic file (`wght-italic.css`) for every family that has one (all but Space Grotesk, which has no italic, as Oswald and Fira Code have none among the older fonts); a build showed italic faces for Fraunces and Playfair Display, and an import that does not exist fails the build. The notices in `public/fonts-LICENSE.txt` take each family's copyright line from its package's license file. For Source Sans 3 and Source Code Pro the lines are Adobe's own, read from the `LICENSE.md` of adobe-fonts/source-sans (2010-2024) and adobe-fonts/source-code-pro (2023), since the Fontsource packages say "Google Inc.". The bundle grows by nine variable families.
- **Preview scroll and title (T29).** The card scrolls instead of fading out at the bottom, so nothing is cut off any more (this replaces the fade of D50). It does not trap the wheel (no `overscroll-none`), so at its end a scroll goes on to the Settings panel, as it does from the preset list. It uses the same scroll-only scrollbar as the list: `data-scrolling` for 800 ms after a scroll and a transparent thumb otherwise, one CSS rule for both. The title is "Preset Preview: " and the name in the same weight.
- **Built-in icon and actions (T30).** The Built-in text is a gray lock icon after the name, with the Built-in tooltip (a lock because it says "fixed, a copy is yours to change"). A built-in row has one action, Duplicate, so it is the Duplicate icon button of the theme cards (copy icon, tooltip Duplicate) and the menu is gone from built-in rows. That drops `Reset overrides` from a built-in's menu: it never was the only way, since a click on a row (the active one too) drops the overrides, and so does the reset icon of the Font preset row. A user's preset keeps its menu, now with a vertical ellipsis, and so do the theme cards' menus, for consistency.
- **Order of the groups (T31).** "Move the Themes group in Settings > Appearance, after the Themes group" has the same word twice; both readings I could think of (after Fonts, or before Window) give Interface, Fonts, Themes, Window, so that is what the page shows. The cards render inside the settings loop, before the Window heading, and a search still shows them at the top.

### D50: Choices the plan left open (T24 to T27)

- **Width (T24).** The cap is 90rem, the token `--spacing-settings` (4 cards of 20rem, 3 gaps of 3rem, the grid's 1rem of padding), on one wrapper inside the scrolling panel, so the scrollbar stays at the window's edge and the content sits at the left, next to the category list. Centering it is a one-class change; I did not guess. The wrapper holds the heading row too, so the search field and the heading stop at the same edge. It is in rem, so it grows with window zoom like the cards do.
- **Corners (T25).** The cause was in the generated toggle-group item: its first and last corner classes keyed on `group-data-horizontal`, an attribute Reka never sets, so the outer corners were 0px next to a Button's 3.2px. The two corner classes now read a per-item custom property set to the Button's radius for the item's size (the small one is `min(var(--radius-md), 12px)`, the others `--radius-lg`). Vertical groups are not used, so their rules are gone. The border classes of that file use the same dead attribute, so joined items still have a double border between them; I left that alone (not asked).
- **Preview text (T26).** About fixing a flaky test, because the owner wants developer text. Three paragraphs (the first has three sentences and the inline code, ISC-1259), a four-line TypeScript function (kept short as asked), and a list of six. The card fades out at its bottom edge, so the cut mid-line reads as a fade (T29 replaced the fade with scrolling, D51). The first version cut the code from a 770px card down (a long inline code, a second paragraph on two lines); the text above the code is short now and all the fill is below it, so the code block is whole from a 568px card in both layouts (measured, with the layout read from the positions). Compact, which has more room, fills the card too: the last item of the list passes the bottom edge in every preset.
- **Font combinations (T27).** The request said "4 more combinations for 3 new presets", so the page offers four and the owner picks three. The page is a single local file with the fonts loaded from Google Fonts, so it needs a connection; embedding the font files would make it work offline but about 1 MB larger. All twelve families are open source on Google Fonts and have a variable package on Fontsource (checked with npm view), and all have a real 600 weight; single-weight display faces were left out for that reason. A preset has no heading weight or letter-spacing field, so every card sets headings at the editor's weight (650) and heading scale (H1 1.7, H2 1.45) with no letter-spacing, code at a 1.5 line height, and Compact by the app's own rule (sizes x 0.86, line height - 0.1). Only the preview of the document in each combination differs: the text, sizes and colors are the same for all five cards. The new presets are not in the app yet: they wait for the owner's pick, then bundling the fonts, the licence file and the preset definitions.

### D49: Choices the plan left open (T23)

- **Four columns at most.** The owner's real window showed five cards in a row with eight themes, so the container-query steps above 74rem (five at 93rem up to eight at 150rem) are gone; four columns hold from 74rem on and the cards stay at 20rem, so a wider section leaves empty space at the right. The 4-column step was not changed. The count in the real Tauri window was not looked at; the mock host at a 1700px window gives four.

### D48: Choices the plan left open (T22)

- **Colors came from the screenshots.** Computer use was not available here, so Fjord (T3 Code's Ocean) and Moss (its Grove) were read by sampling pixels of the owner's two screenshots: Ocean page `#17212b`, panel `#1e2d3b`, selected `#37536a`, blue `#74bbef`, teal `#5bd0d6`; Grove page `#1b2821`, panel `#21362b`, selected `#37604a`, green `#6ed79d`, amber `#e3b34e`. T3's values for tokens a screenshot does not show (syntax colors, diff, warning, git states) were not read; those are Flitmark's own, in the hue family.
- **Deviations the contrast contract forced.** Git-untracked is `oklch(0.77 0.12 25)` in both (the sidebar accent needs 4.5). Pane handles are set for 1.6 against the page (Fjord `oklch(0.375 0.04 246)`, Moss `oklch(0.387 0.04 162)`), inside the 1.5 to 1.7 band. Moss's table stripe is `oklch(0.295 0.03 161)` so it shows against the page (1.08).
- **Dark only.** No light variants; each file is a full token set like Dark's.
- **Order.** `BUILT_IN_IDS`, the card order and the theme choices all run Dark, Light, Onyx, Monochrome, Sepia, Fjord, Moss (System first on the cards, last in the choices). Start from lists the built-ins in that order, so it offers Fjord and Moss.
- **Names are taken.** `BUILT_IN_LABELS` holds fjord and moss, so a user cannot name a theme that and a file named fjord.json or moss.json is ignored with the notice. An existing user theme with one of those names would now be ignored; the owner's themes folder is empty, so none is. The tests that named a user theme Moss now use Birch.
- **Not done.** A look at both themes in the real Tauri window; only the `pnpm dev` mock host was used.

### D47: Choices the plan left open (T21)

- **Dark's blue.** `oklch(0.73 0.135 255)` (was 0.68 with chroma 0.17). The sRGB gamut at hue 255 narrows as the blue gets lighter (the largest chroma is about 0.135 at 0.73, 0.145 at 0.72, 0.12 at 0.76), so a lighter blue is also a little paler; keeping chroma 0.17 would be clipped by the screen. Contrast: the dark label 8.3:1, the blue on the page 6.8:1. Caret and primary-foreground stay Onyx's; the drop mark is the new primary at 22%.
- **Light's blue.** `oklch(0.555 0.17 255)` (was 0.53): the lightest that holds 4.5:1 for the near-white label and for the blue as text on the page is about 0.56 (4.51); 0.555 leaves a margin (4.61). It is a small step; a clearly lighter Light blue would mean a dark label on it and a looser rule for blue text on the page, which I did not do. Drop mark follows; caret stays.
- **Onyx's blue is untouched** (still 0.68), so Dark is no longer Onyx's blue exactly.
- **Status bar.** The `--spacing-statusbar` token went from 1.5rem to 1.875rem (30px): the bar's height is that token, so the status bar and the Theme preview's miniature both grow and no padding class is added. The text stays centered. Not measured: where the editor's bottom edge now sits relative to anything that assumed 24px (nothing in the code or tests did).
- **Onyx's tab strip** is 0.22 (was 0.18; the chrome beside it stays 0.15). 0.24 failed an existing rule (the hover color of an idle tab must show against the strip by 1.05; Onyx's accent is 0.24), so 0.22 (1.053) is the lightest step without also changing Onyx's accent. "Pane strips" was read as this tab strip.
- **Onyx's code.** Inline code and code blocks share `--syntax-code-background` and `--syntax-code-border`, so both got lighter: the fill 0.19 to 0.23, the border 0.30 to 0.36 (against black: contrast 1.14 to 1.24 for the fill). Larger steps broke the rules every theme holds (the fill at most 1.25 against the page, the border at most 1.6 against the fill). No separate inline-code tokens were added.

### D46: Choices the plan left open (T20)

- **One conversion, `toHexColor`** (`lib/color.ts`): parse in any of the four formats, write `#rrggbb` or `#rrggbbaa`, lower case; text that is not a color comes back as it is. Every write goes through it: typing in a field (the Sheet), Reset, new and duplicated themes (`customize.ts`, `asHex`), and the picker, which is asked for hex (`format="hex"`; its `format` prop stays, now always hex from the Sheet). Hex typed in capitals or with an alpha goes through it too, so a file never holds `#FF8800`.
- **A typed color equal to the stored one writes nothing**, spelled in any format (`sameColor` instead of a text comparison with the shown text, which is in the chosen format).
- **Files that already hold other formats** are left as they are, as agreed. They still load; the color of one that is changed is written as hex, the others in that file stay as they were, so a file can hold a mix until each color is touched.
- **Precision.** Hex has 8 bits a channel, so an OKLCH color typed in the Sheet comes back as its nearest hex, and the field then shows that hex's OKLCH (`oklch(0.7 0.1 200)` shows `rgb(64, 177, 183)` in RGB mode); out-of-gamut OKLCH colors are clamped into sRGB.
- **The hint** of Show colors as says "How the color editor shows colors. Theme files always hold hex, whatever you pick here." in the Sheet and in the setting's description (`rows.ts`).

### D45: Choices the plan left open (T19)

- **An empty line** is a margin of one body line (`size * lineHeight` of the density in force, as px), not an empty element, so it follows the preset and Compact. It sits after the heading, after the first paragraph, after the second, and so before the code block.
- **The second paragraph and the link.** The owner said to add a paragraph if room was left. With the empty lines the System card had 81px free, enough for one short line plus its gap. The link is a `span` styled as the editor draws a link (`--syntax-link`, underline), not an `a`: nothing in a preview may navigate.
- **The code sample lost a line.** With the second paragraph Editorial and Journal clipped the code by 14px at a 666px card, so the sample went from five lines to four (the `const minutes` line folded into the return), the fallback agreed with the owner. Measured free space then: 7px for Editorial and Journal, 21 for Modern, 48 for System, in Comfort.
- **Narrow cards clip more than before.** Measured (Comfort): in the wide layout, which starts at a 56rem container with a card of 476px, Editorial and Journal clip the code by 23px, System and Modern by 8px; all five fit from a 566px card (a container of 62rem). In the stacked layout they fit from a 766px card (a 48rem container); at 716px Editorial and Journal clip 21px, at 466px up to 49px. Before T19 nothing clipped down to 466px, so this is a loss of ISC-1259's no-clipping at the narrow end, the price of the empty lines (two lines of 27px) and the second paragraph. Not changed: the breakpoint, the card height and the paragraph lengths are as agreed in T15; the owner can choose between a higher breakpoint, showing the second paragraph only when it fits, or accepting the cut.

### D44: Choices the plan left open (T18)

- **Start from.** A Select like the one of New preset (`SelectTrigger` with the choice's name, a list of options), the label at the left in a 5rem column shared with Name, so the two fields line up. The options are the same six as the buttons were; the first is still Dark and "The theme in use" is last. Choosing writes nothing, it only sets which palette the draft starts from.
- **Show colors as** is the `ChoiceGroup` of Comfort and Compact: Hex, RGB, HSL, OKLCH, with `aria-label="Show colors as"`. `SettingRow` got an `inline` prop that draws the control on the label's line at the right (`ml-auto`, `data-setting-inline-control`) and keeps the description and key under it; both Sheet rows use it, so the switch of Hide contrast warnings and the toggle group sit the same way. In a 280px Sheet the label of Show colors as wraps to three lines next to the four buttons; nothing overflows.
- **Based on.** The whole paragraph is gone, including its second sentence ("Fixed when the theme was made: a color the file leaves out comes from it."). Owner item: that sentence went with it.
- **Colors list.** `border-b` left the token rows; each group keeps its own `border-b` and is `mt-16` (4rem, twice `mt-8`); the first group is `first:mt-2` under the Filter.
- **Filter colors** has the Search icon at `left-2.5 size-3.5`, the input `pl-8`, copied from the font preset filter, and a test compares the classes with that file's.

### D43: Choices the plan left open (T17)

- **Dark takes Onyx's blue exactly; Light takes its hue and chroma.** Dark: `--primary: oklch(0.68 0.17 255)` and `--primary-foreground: oklch(0.14 0.03 255)`, the same text as in `onyx.css`, with Onyx's caret and drop mark. Onyx's lightness 0.68 is 2.75:1 on the Light page, and the contract needs 4.5 for `primary` on `background` (`CONTRAST_PAIRS`), so Light is `oklch(0.53 0.17 255)`: the same hue and chroma, as light as the page lets it be (5.13:1 on the page, 4.56:1 on its status bar, 5.13:1 for the near-white label on it; at 0.50 the chroma is outside sRGB). The caret is `oklch(0.5 0.12 255)`, the drop mark the primary at 18%. Relaxing the contract was the other way; I did not. Owner item: Light's blue is darker than Onyx's.
- **System** has no color of its own: its halves are Light and Dark, so both now show the blue (the card swatches and the dirty dot too).
- **Not changed.** The diagram series, the selection color (hue 230) and the git colors; the old teal survives nowhere in the two files as a token at hue 182 or 188 (a test checks).
- **Status bar line.** `border-t border-handle` on the status bar, and on the status bar of the miniature app of the Theme preview. The pane split is the `handle` token, so it is the same color in every theme; the bar stays 24 px tall (the box includes the border), checked in the browser in Dark and Light. The card pictures (`ThemeCardArt`) draw no pane lines, so they do not get one either.

### D42: Choices the plan left open (T16)

- **How the columns are chosen.** A card is at most 20rem; the grid has `gap-12` (3rem, twice the `gap-6` of T11) and `p-2`. The number of columns is a container-query step on the section: 1; 2 from 36rem; 3 from 52rem; 4 from 74rem; 5 from 93rem; 6 from 112rem; 7 from 131rem; 8 from 150rem. Each threshold is the width at which that many cards fit at their smallest allowed size: 15rem for three and 16rem for two and for four or more, plus the gaps and the 1rem of padding. So a card is never under 15rem (unless the pane is), and "almost room for one more" now means room for it at 16rem (15rem for the third). The first try was 13rem for the third (T11's minimum, three from 46rem): the screenshot at a 46.5rem section showed Monochrome cut to "Monochro..." (the name needs 217 px, the card was 211), so the floor went to 15rem, where the longest built-in name has room (cut 0 px at 15rem, 6 px at 13.2rem). The old `auto-fill` counted columns by the 20rem maximum, so it left the third empty until 66rem; the steps give three from 46rem. The classes are literal because Tailwind reads them from the source; `themeCards.test.ts` parses them and sweeps the width from 15 to 160rem against the rules, so a typo in a threshold fails.
- **The size jump.** At 52rem the grid goes from two 20rem cards to three 15rem ones, because three to a row takes priority (the owner's rule). The same happens at 74rem (three at 20rem to four at 16rem). Between about 67rem and 74rem the cards are 20rem as before. A larger UI size (up to 16) widens a footer name by about a fifth, so the longest names may cut at the floor then; the name has a tooltip when cut.
- **Measured.** Real browser, Settings Appearance (section width: cards, size): 88.4rem: 4 of 19.6rem; 68.4rem: 3 of 20rem; 64rem (the owner's screenshot case: cards 400 device px at 125%): 3 of 19rem; 52.1rem: 3 of 15rem; 51.5rem: 2 of 20rem; 40.9rem: 2 of 18.4rem; 37.1rem: 2 of 16.6rem; 30.9rem and 24.6rem: 1 of 20rem; the gaps 48 px across and down at every width.
- **New theme.** It left the area under the cards for the heading row. `ThemeCards` now draws that row itself (the `heading` prop, which the screen sets, adds the Themes heading at the left; a search that shows the cards under its results has the button alone at the right), so the heading moved from `SettingsView` into the component, and `SubGroupHeading` got a `flush` prop that drops its margins. The row is outside the section that a draft in the Sheet dims and makes inert, so the button is disabled itself while one is open. The button's vertical center equals the heading's (356 px both at 1600 px).
- **Test changes.** The ISC-1231 test said New theme sits after the grid and now says before it, in the heading row.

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
