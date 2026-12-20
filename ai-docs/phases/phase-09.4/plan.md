# Phase 9.4: Ready to release

**Goal:** the app has its final name and icon, and everything a first release needs is in the repo and tested: notices, changelog, setup guide, release workflow and README.

**Why now:** the owner asked for it on 2026-12-20, before the release work in Phase 10. `decisions.md` keeps every answer and its reason.

## How the phase runs

- **One task, one commit.** Tasks are `P9.4-T1` to `P9.4-T9`, with the subject `[P9.4-Tn] Short imperative description`.
- **Claims first.** F31 is written open in `ISA.md` with this plan (ISC-1526 to ISC-1548).
- **"The old name"** is written that way in this plan, the tasks and the ISA, so the rename cannot garble them. `decisions.md` spells it out once.
- **Order:** T1 first. T9 waits for the merge. Until T9, GitHub links in the app do not work, because they already point at the new address.
- **Left to Phase 10:** single instance, security review, file association, the beta tag and the final sweep.
- **Branch:** `feat/phase-09.4-documentation`.

## P9.4-T1: Rename

| Where | New form |
|---|---|
| Text people read | `Flitmark` |
| Package, crate, exe, command, temporary files, thread and event names | `flitmark` (library `flitmark_lib`) |
| Environment variables | `FLITMARK_*` |
| Portable marker | `flitmark.portable` |
| Identifier, and so the app data folder | `com.balazsbohonyi.flitmark` |
| Repository address | `github.com/balazsbohonyi/flitmark` |

Covers code, tests, fixtures, scripts, the project skill and all planning docs, including old decisions and evidence. Git history and merged pull requests stay. Read each prose hit, since "an" before the old name becomes "a". `Cargo.lock` changes through cargo, not by hand. A new `no-old-name` rule in `scripts/check-arch.mjs` builds the word from two pieces, so it does not report itself, and its tests build their planted names the same way. Sort the hits by hand: the same lowercase word is prose in an error message (`Flitmark`) and a name in code (`flitmark`), and the tests that read those messages change with them.

**Done when:** `pnpm check`, `pnpm check:rust`, `pnpm test:web` and `pnpm test:rust` pass and the app has been looked at in `pnpm tauri dev`. Closes ISC-1526 to ISC-1529.

## P9.4-T2: App data

With the app closed, copy the old roaming data folder to the new one, once, by hand. The index cache can stay behind. The web view's own folder under Local is made again by itself. No migration code. The owner deletes the old folders when satisfied.

**Done when:** the hashes of the old folder match before and after, and the owner finds everything in place. Closes ISC-1530 and ISC-1531.

## P9.4-T3: Icons

Redraw the owner's folded F (cyan ribbon, slate middle bar with a cut corner, dark tile) as a clean SVG: transparent around the tile, less empty margin, and a simpler drawing for 16 px. The original is a JPEG on an off-white background, so it is the model and not the source. Show it to the owner first. The SVG sources and a build script go in the repo. `pnpm tauri icon` makes the set, and the script puts the small drawing into the 16 px layer of `icon.ico`.

**Done when:** the owner has approved the drawing, and a release build shows it everywhere. Closes ISC-1532 to ISC-1534.

## P9.4-T4: Licenses

Run the `update-licenses` skill. A script writes one third-party notices file with the full text for every row of `licenses.csv`. It reads the texts from the installed packages and crates, and stops on a missing one. The installer ships that file, `LICENSE`, and the font and icon notices. This closes the two notice items in the ISA's Remaining Work for the installer; T7 does the portable zip.

**Done when:** the tests pass and an installed copy has the files. Closes ISC-1535 and ISC-1536.

## P9.4-T5: Changelog

`CHANGELOG.md` in Riftle's style: Unreleased on top, then one entry for the first release, grouped by feature area and written for users. Help > Release Notes opens the GitHub releases page through a Rust command with a fixed address, like the project page.

**Done when:** the tests pass and the new command is in `architecture.md`. Closes ISC-1537 and ISC-1538.

## P9.4-T6: Developer setup

`docs/DEV-SETUP.md`, modelled on Riftle's: tools with the versions this repo pins, first run, the everyday commands, tests, the perf harness, environment variables, a portable dev build, rebuilding icons, and stale icon troubleshooting. NSIS only, so no WiX.

**Done when:** the steps have been followed in a fresh clone. Closes ISC-1539.

## P9.4-T7: Releases

- **Scripts:** set the version, check it against a tag, extract release notes, build the portable zip, write checksums. They are Node scripts, so the workflow stays thin and the tests run here.
- **`.github/workflows/release.yml`:** adapted from VoxWeave's. A `v*` tag runs the version check, builds NSIS with the pnpm version from `packageManager`, and makes a draft release with the installer, the portable zip, the checksums and the notes.
- **`docs/RELEASING.md`:** beta and stable steps, a disposable test tag, checking the draft, publishing, and undoing a bad tag.
- **Version:** `1.0.0-beta.1` in every file. No tag in this phase.

**Done when:** the tests pass and a local build gives an installer and a zip that starts in portable mode, and the release scripts are in `architecture.md`. Closes ISC-1540 to ISC-1545.

## P9.4-T8: README

Every feature, grouped by area in short bullets, with 3 or 4 screenshots of the renamed app. Add install steps, the SmartScreen warning and how to check a download, portable mode, privacy, and credits for the fonts and icons. Keep "Why it exists" and "Principles", shorten "Why Rust", and link to the setup and release guides. Collect the features from the menus, the Settings groups and the phase plans, not from memory.

**Done when:** the link test passes and the owner has read it. Closes ISC-1546 and ISC-1547.

## P9.4-T9: Repository and folder

After the merge, and only on the owner's go: rename the repository with `gh`, update its description, point `origin` at the new address and check the redirect. Never create a repository with the old name again, since that ends the redirect.

Then the owner renames the local folder, with the app and all sessions closed, from written steps. They cover the T3 Code project, the agent's project memory folder, the LifeOS project list, and reopening the folder in the app.

**Done when:** both addresses lead to the same repository and `git fetch` works. Closes ISC-1548.
