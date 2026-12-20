# Phase 9.4 decisions

Flitmark was called mdmate until this phase; commits and pull requests from before it use that name.

## Names considered and dropped

| Name | Why not |
|---|---|
| Flint | Three note-taking or Markdown apps have the name |
| FlintMD | The GitHub organization `flint-md` makes one of them: a Tauri and Rust Markdown app with live preview |
| Flintext | Free, but still leads with Flint |
| VeloWeave | Planned first. "Velo" is a bicycle in French, and its `.com` and GitHub account are taken |
| VeloceWeave | Free, but long and easy to mispronounce |
| Veloce | Siemens and several desktop apps use it, and Veloca is a Markdown editor |
| Caret, Alloy | A Markdown editor, and a Grafana product |

## Planning interview (2026-12-20)

The owner and the agent settled the phase in one interview before any code.

| # | Question | Answer |
|---|---|---|
| D1 | Name | **Flitmark**: to flit is to move fast and lightly, and "mark" hints at Markdown without "MD", which the owner did not want at first. It is short and fits the folded F logo. The command is `flitmark`, since `flit` is a Python packaging tool |
| D2 | Name check (2026-12-20) | No GitHub account or repository, crate, npm or PyPI package has the name. `flitmark.app` and `.dev` look unregistered, `.com` is taken. No trademark search was done. Known and accepted: it is one letter from Flintmark, a VS Code extension with live preview |
| D3 | Phase boundary | 9.4 prepares, Phase 10 ships |
| D4 | Reach of the rename | All tracked files, history docs included. Git history and merged pull requests stay |
| D5 | Existing app data | Copied once by hand. No migration code, since nothing was released and that code would keep the old name in the app |
| D6 | GitHub | Repository renamed with `gh` after the merge. GitHub redirects the old address, so there is no second remote |
| D7 | Local folder | Renamed last, by the owner |
| D8 | Keeping the old name out | A rule in `pnpm check`, which allows only the line at the top of this file |
| D9 | Version | 1.0.0, with 1.0.0-beta.1 first to test the installer, the zip and the workflow |
| D10 | Changelog | `CHANGELOG.md` grouped by feature, release notes taken from it, and Help > Release Notes |
| D11 | Licenses | CSV refreshed, one file with the full texts, shipped in both downloads. The app stays MIT |
| D12 | Logo | The owner's folded F, first made for the name Flint, redrawn as an SVG. Three sketches of a W, drawn while VeloWeave was the choice, are not used |
| D13 | Small icon | 16 px gets its own simpler drawing, since the folds vanish at that size |
| D14 | README | Every feature by area, screenshots, install, portable mode and privacy; build steps move out |
| D15 | Developer setup | `docs/DEV-SETUP.md` |
| D16 | Release model | As in VoxWeave: a tag builds a draft, and the owner publishes it by hand |
| D17 | Additions to that model | One version command, notes from the changelog, a failed build when versions disagree, and checksums |
| D18 | Formats | NSIS installer and portable zip. No MSI |
| D19 | Code signing | Not for 1.0. The README explains the SmartScreen warning |
| D20 | Order | Rename, data, icons, licenses, changelog, setup, releases, README last so its screenshots are right |

## T1: Choices the plan left open

- **Frontmatter too.** The `slug` and `project` fields of `ISA.md` changed with the rest (D4), and so did names inside old evidence, such as test folders and exe paths.
- **The rule reads untracked files.** It lists what git tracks and what it would track, so a new file with the old name fails before it is committed.
- **Test time limit.** The full web suite timed out in 5 to 6 of the theme screen tests at 5 s, and all 147 pass alone. Phase 9.3 raised single tests (D39 there); the limit is now 20 s for all, in its own commit.

## T2: What the copy holds

- **Nothing points into the old data folder**, so it can be deleted once everything is seen to work.
- **Old name left in the copy.** The header comment of `keybindings.json` still has it, and the session, recent list and folders name paths on disk that have it. They are the owner's files, so they were not edited. The paths matter at T9, when the local folder is renamed.

## T3: The drawing and the script

- **No cut corner.** The owner dropped the cut corner of the slate bar when the work began, which changes D12 and the plan. The end of the bar leans like the other edges.
- **What changed against the picture:** the margin went from 10% to 3%, the tile is transparent around its corners, and the parts overlap underneath, so no seam shows.
- **The 16 px drawing** has no folds, straight edges on whole pixels and a lighter bar. 24 px, the small icon at 150% scale, keeps the folds.
- **One command:** `pnpm icons`, from `scripts/icons/icon.svg` and `icon-small.svg`. It also writes `src/assets/icon.png` for About. The CLI writes the parts of `icon.icns` in a random order, so the script sorts them and a rebuild gives the same bytes. The 32 px layer stays first in `icon.ico`, as it was.
- **The installer has the icon too** (`installerIcon`), which the plan did not name.

## T4: The licenses

- **The list was current.** `build-licenses.mjs --check` found 364 rows and no change, so only the notices are new.
- **Ten packages ship no license text.** Theirs come from their own repositories, and `scripts/license-texts/` keeps them with their addresses.
- **The same text is printed once,** with every package it covers: 209 texts for 364 rows.
- **The script fails** when a text does not fit the license in the list, so a wrong file cannot slip in.
- **The installer was listed, not installed** (ISC-1536 refined). An install writes to the registry and the Start menu.

## T5: The changelog

- **The version went to 1.0.0-beta.1 here,** not in T7. The changelog test compares its top version with `package.json`.
- **The heading of the first version has no date yet.** It says "not released yet", and the release notes script refuses a heading without a date, so a release cannot go out with it.
- **Release Notes was not clicked in the real app.** Its address answers only after the repository has its new name (T9). The menu row was seen, and tests cover the rest.

## T6: The developer setup

- **The clone came from this folder,** since the address in the guide answers only after T9. The tools were already on this machine, so installing them was not tried.
- **The guide warns about the data folder.** A dev build shares it with an installed Flitmark, so the guide shows `FLITMARK_DATA_DIR` before the first run.
- **No editor extensions and no WiX,** unlike Riftle's guide.

## T7: Releases

- **No `tauri-action`.** VoxWeave uses it; here the workflow builds with `pnpm tauri build` and makes the draft with one `gh release create`. The draft then appears with all its files at once, and only that step sees the GitHub token.
- **No Rust cache in the release job.** It is slower, but a release never holds something an earlier run left behind.
- **The checks run before the build:** the tag, then the changelog. A mistake shows in seconds.
- **The zip lists its licenses from `tauri.conf.json`,** so it cannot drift from the installer.
- **The checksums are one file,** `SHA256SUMS.txt`, which `sha256sum -c` reads.
- **Five commands in `package.json`:** `release:version`, `release:check`, `release:notes`, `release:zip` and `release:checksums`.
- **The workflow has not run on GitHub.** It needs a pushed tag. Its commands ran here, up to the draft.

## T8: The README

- **The pictures show made-up notes** from a neutral folder, because the title bar shows the full path. They come from the release build at twice the size, so they stay sharp.
- **Double-clicking a file is not promised.** The old text said "double-click a README", which needs the file association of Phase 10. It now says "open a README".
- **The section "What it's for" is gone.** The feature list covers it.
- **The link test also checks headings,** and leaves web addresses alone, since some answer only after T9.
- **The owner read it** and found everything right (ISC-1547).

- **Node 22.18 is the lowest version now,** in `engines` and in the guide. It was 22.12. Run with 22.12.0, the release scripts fail, because that version cannot run TypeScript files; with 22.18.0 they work. The owner chose to raise `engines`.

## T9: The repository

- **The description changed too,** from "Rust based Markdown viewer with Obsidian-style inline editing" to "Fast desktop Markdown editor with Obsidian-style inline editing", which matches the README.
- **A second git worktree points at this folder,** so the folder steps end with `git worktree repair`. The plan did not know about it.
