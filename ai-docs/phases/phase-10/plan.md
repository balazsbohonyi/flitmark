# Phase 10: Ship the first beta

**Goal:** a stranger can install Flitmark 1.0.0-beta.1, double-click a `.md` file, and trust it with a file someone else wrote.

**Reviewed on 2026-12-20**, after Phase 9.4 and before any work here. `decisions.md` keeps the answers and their reasons.

## How the phase runs

- **The phase ends at the beta.** 1.0.0 comes later, after more testing and small fixes, so `ISA.md` stays at `phase: climbing`.
- **Claims first.** The new claims are ISC-1549 to ISC-1562, in F11 of `ISA.md`.
- **Order:** T1, T2, T3, the pull request, its merge, T4, T5. The tag goes on `main`, so T4 waits for the merge.
- **The owner's go-ahead** is needed for each tag, the merge, publishing, and any change to Windows itself.
- **Branch:** `feat/phase-10`.

## P10-T1: Launch handling

Files and folders given at launch open in the running window, or in a new one when none runs.

**Spike first: one instance per data folder.** `tauri-plugin-single-instance` names its Windows lock after the app identifier only. Used as it is, a portable copy or `pnpm perf` would hand over to the open Flitmark and quit. Find the simplest way that keeps copies apart:

- no lock when `FLITMARK_DATA_DIR` is set, and an identifier of its own for a portable copy, set before the app is built. Check what that moves, since the WebView2 profile follows the identifier; or
- a small lock of our own behind the platform trait, named after the data folder.

Record the choice in `decisions.md`. A dev build without `FLITMARK_DATA_DIR` shares the installed app's data folder, so it hands over to it. Say so in `docs/DEV-SETUP.md`.

**Behaviour:**

- The first argument is the exe and is skipped. Relative paths resolve against the folder of the launch they came from.
- Rust grants the paths, as it does for the open dialog. The page learns about them through `src/platform/`, with a mock, and cannot name one itself.
- On a cold launch the session comes back first, then the file opens as the active tab. Paths that arrive before the page is ready wait in a queue.
- A folder opens in the sidebar.
- A launch with no path brings the window to the front, restored if it was minimized.
- Several files picked in Explorer start several launches at once. They all end in one window.
- Network paths stay refused, with a toast. Today `Access::resolve` asks the file system before it checks, which already contacts the host, so a path spelled `\\host` must be refused on its text. A mapped drive is refused after it resolves.

**If a crate is added:** pin it to major 2, then run the `update-licenses` skill so the list and `THIRD-PARTY-NOTICES.txt` stay complete.

Measure ISC-4 (startup) again at the end, because this adds work to every start.

**Done when:** the launches above work in the real window, and `architecture.md` describes them. Closes ISC-161 to ISC-163, ISC-1549 and ISC-1551 to ISC-1554.

## P10-T2: Security review

**Extend `hostile.md` first,** through its generator `scripts/fixtures.mjs`: an HTML block, a standalone SVG, math and a Mermaid diagram, each with hostile content.

**Review every path a document can reach:**

- `<img>` tags: allowed attributes, the address allowlist, no script or style
- HTML blocks built from allowlisted data
- a standalone SVG shown as a `data:` picture, and the `data:` in `img-src` it needs
- KaTeX's output, Pele's diagrams, and the DOMPurify path for their SVG
- pasted and dropped pictures: copied only into a folder inside the document's folder
- link following, and the fixed addresses behind Project Page, Release Notes and the license links
- the launch paths from T1
- git in an opened folder: the filter programs a repository's own config can name (see `architecture.md`)

**Review the rest:** the capabilities, the CSP, and the `no-network` rule, which accepts `data:`, `blob:` and `'unsafe-eval'` in every directive. Tighten it where the app does not need them.

**Check the dependency graph.** The rule reads direct dependencies only. Look at the resolved one with `cargo tree`, for Windows and for all targets, and explain any network crate. This closes the item under Remaining Work.

**Run the release build** on `hostile.md` with Process Monitor and `pktmon`. Process Monitor comes from Microsoft's Sysinternals page (owner's approval, 2026-12-20). `pktmon` needs an elevated terminal. WebView2 may contact Microsoft by itself, so capture a run with an empty document as well and compare the two.

**Done when:** no process starts, no SMB traffic appears, and the document adds no traffic except its `https` images. Anything the empty run shows is written down, and the README's privacy text is corrected if it no longer holds. Closes ISC-15, ISC-19, ISC-20, ISC-1556 to ISC-1558, and ISC-1563 to ISC-1566 for what the review found.

## P10-T3: File association and its documents

**Not `bundle.fileAssociations`:** Tauri's installer then always sets the association, with no question. Use `nsis.installerHooks` instead.

- After the files are copied, a Yes/No question offers to open `.md` and `.markdown` files with Flitmark. No is the default.
- A silent or passive install does not ask and changes nothing.
- Yes writes our own file type under the current user and remembers what was there before. It never touches the choice Windows protects (`UserChoice`), so an app the user has already picked may stay.
- Installing again over a Yes must not save Flitmark as its own predecessor.
- Uninstall puts the earlier values back, unless another app has changed them since.
- Windows is told about the change, so Explorer shows it without a restart.

PATH stays as it is (owner's decision), so the command line needs the full path to the exe.

**Documents:** the README gains opening from Explorer, launching with a file or folder, and the limit on network paths. The `1.0.0-beta.1` section of the changelog gains the same features. Check `architecture.md` and `docs/DEV-SETUP.md` too.

**Clean Windows:** use Windows Sandbox. The owner turns it on, which needs admin rights and probably a restart. The fallback is a new local user account, which is enough for a per-user install. Check first whether WebView2 is there: the installer fetches it when it is missing, and the portable zip does not.

**Done when:** the clean run shows the association only after a Yes, and the uninstall puts things back. Closes ISC-164 to ISC-166, ISC-1550, ISC-1555, ISC-1559 and ISC-1560. ISC-1550 and ISC-1555 are from T1, and need an installed copy and files that open from Explorer.

## P10-T4: First beta

Phase 9.4 wrote the workflow, the scripts and `docs/RELEASING.md`. The workflow has never run on GitHub.

1. **Test run,** before the merge: follow "A test run" in the guide with `v0.0.0-test.1`, then remove every trace. Branch it from `feat/phase-10`. Fix what it shows in the phase branch.
2. **Date the changelog heading** of `1.0.0-beta.1`. It says "not released yet", and the workflow refuses a heading without a date.
3. **Merge the phase's pull request** and wait for CI on `main`.
4. **Tag `v1.0.0-beta.1`** on `main` and wait for the draft.
5. **Check the draft** as the guide says: notes, prerelease mark, three files and checksums. Run the installer and the zip on the clean Windows.
6. **Publish,** on the owner's go-ahead.

**Done when:** the beta is published, and both downloads from it ran. Closes ISC-167, ISC-168 and ISC-1561.

## P10-T5: Final sweep

- The owner reads the README as a stranger and installs the published beta from it.
- Click Help > Release Notes in the installed app. Its address did not answer when 9.4 built it.
- Follow `docs/DEV-SETUP.md` from a fresh clone of the GitHub address. 9.4 cloned the local folder.
- Drop files on the tree and on a pane at 125% display scale.
- Rerun all fast probes and the speed claims. Faults found here go into the next version, unless the owner wants a second beta.
- Update the status line in `AGENTS.md`. These edits come after the tag, so they need a small pull request of their own.

**Done when:** every claim is closed on evidence. Closes ISC-170 and ISC-1562.

## Left for after the beta

- 1.0.0 itself, after more testing
- The Windows 11 snap-layout flyout on the maximize button
