# Phase 10 decisions

## Plan review (2026-12-20)

The plan was older than Phase 9.4, so the owner and the agent reviewed it before any work.

| # | Question | Answer |
|---|---|---|
| D1 | Single instance | One instance per data folder, so a portable copy, the perf harness and test runs do not hand over to the open app |
| D2 | Installer opt-in | A Yes/No question at the end of the install, No by default. A real checkbox needs our own copy of Tauri's installer template, about 900 lines to keep up with |
| D3 | PATH | Left alone for 1.0. The command line works with the full path |
| D4 | Launch with a file | The session comes back and the file is the active tab. A second launch with no file brings the window forward |
| D5 | Launch with a folder | It opens in the sidebar |
| D6 | Network paths | Still refused, with a message. The README names the limit |
| D7 | Clean Windows | Windows Sandbox, turned on by the owner. The fallback is a new local user |
| D8 | Security tools | Process Monitor from Microsoft, and the built-in `pktmon`. No Wireshark |
| D9 | End of the phase | The published 1.0.0-beta.1. 1.0.0 comes later, after more testing and small fixes |
| D10 | Leftovers | No "Check for Updates", which Phase 9.3 had left for this phase. The snap-layout flyout waits until after 1.0. Drops at 125% are tested in T5 |

## What the review found

- **The single-instance plugin** builds its Windows lock name from the identifier and offers no other name (read in its source, 2.5.5).
- **`bundle.fileAssociations`** sets the association on every install. Tauri CLI 2.12.4 has four installer hooks, and none of them can add a checkbox page.
- **Tauri's own association macros** save the earlier file type again on each install, so a second install would save Flitmark as its own predecessor. Ours must not.

## T1: Launch handling

- **A lock of our own, not the plugin.** The plugin could keep copies apart only if a portable copy had an identifier of its own, and its WebView2 profile would move with it. A named pipe named after the data folder is one file behind the platform trait, adds no crate, and answers before Tauri starts: a second launch ends in about 20 ms.
- **A launch during closing waits** and then starts by itself, or its file would be lost with the app that is ending.
- **No answer means a message, not a second app.** Two processes on one session would overwrite each other's unsaved text.
- **A file already open is shown where it is,** in whatever pane, as a followed link does.
- **A launched folder shows the sidebar,** also when it was hidden.
- **The restore messages come after the launched file is open,** because a toast goes when the active tab changes.
- **macOS and Linux** start a new app each time. They do not ship yet.

## T2: Security review

- **A repository could start programs.** Opening a folder asks git for its status, and a repository's own config could name a program for that: as a filter, as a filter of a submodule, or as the server of a missing object. Phase 9.1 knew of the filters and took them for a risk without a switch. Setting each one back by name works, so all three are closed (`architecture.md`, "Git status").
- **The owner's own filters stay.** Only what the repository sets is undone, so Git LFS from a normal install keeps working. A filter set up inside one repository does not run, and its files can then show as changed.
- **One risk is left for the owner:** a repository can make git read from a network share. It is under Remaining Work in `ISA.md`.
- **Single permissions instead of Tauri's default set.** The page used nine window calls and the events; the default set also held menus, the tray, images and paths.
- **The CSP names `form-action`,** which `default-src` does not cover.
- **WebView2 contacted Microsoft by itself,** also with an empty document: its settings from `config.edge.skype.com` and reports to `ecs.nel.measure.office.net`. `--disable-background-networking` stops both, and pictures from the web still load, so the README's privacy text holds as written. The local proxy lookup (`wpad`) stays, since pictures behind a company proxy need it. On the owner's network the name resolves to a Microsoft address, and the connection fails at once.
- **The other paths held:** `<img>` tags, HTML blocks, standalone SVG, formulas, diagrams, pasted and dropped pictures, links and their fixed addresses, and the launch paths from T1.
- **A diagram with `style … url()`** is refused whole by Pele, so the fixture leaves it out; the rest of the diagram would otherwise never be drawn.

## T3: File association

- **Installer hooks of our own, not `bundle.fileAssociations`,** which sets the association on every install. Tauri's own macros would also save Flitmark as its own predecessor on a second install.
- **A message box, not a checkbox page.** None of the four hooks can add a page. The question comes after the copy, with No as the default, and a silent or passive install skips it.
- **The earlier value is saved once,** and only when it isn't Flitmark's. Uninstall puts it back only where the type still names Flitmark, so an app picked since is left alone.
- **An upgrade asks again.** A newer installer runs the old uninstaller, which gives the types back. Passing `/UPDATE` through to the uninstaller, as Tauri does for its updater, keeps them; Flitmark has no updater.
- **Tested on a throwaway key.** `tests/installer/hooks.test.ts` compiles the hooks with Tauri's makensis and moves every registry place under a test key, so no test touches the owner's associations. The real installer still needs a clean Windows.
- **The clean run used the owner's own account.** Windows Sandbox is off, and the owner wanted no restart or new user. The association keys were exported first, the data folders moved aside, and both put back afterwards.
- **Windows' own records are cleaned too** (owner's call). Windows writes a list of apps used for a type (`FileExts`) and a record of seen handlers (`ApplicationAssociationToasts`) itself, and after the first clean run they still named Flitmark. The uninstaller now removes Flitmark's entries there and keeps every other app's. `UserChoice` and `UserChoiceLatest` stay untouched.
- **Tauri's install-folder key stays** (`Software\balazsbohonyi\Flitmark`) unless the uninstall's "delete app data" box is ticked. That is Tauri's own behaviour.

## T4: Release

- **DevTools showed only its frame.** The cause was `--disable-direct-composition`, added in P9.3-T81 against a full-screen cursor freeze on Windows 11 with an AMD Radeon 780M. The favicon added at the same time was not the cause: a build with the favicon and no flag drew DevTools.
- **Developer tools are a debug-build feature now** (owner's call). Switching only the overlays off (`--disable_direct_composition_video_overlays=1 --disable_direct_composition_sw_video_overlays=1`) drew DevTools, but the owner saw the cursor freeze return in F11 and Shift+F11. So release keeps `--disable-direct-composition` and has no developer tools: no `devtools` feature on tauri, `devtools_open` refuses, and the command, menu item and setting row are not registered (`devtoolsAvailable`, from `import.meta.env.DEV`). Debug builds the window in `setup` from the config (`create: false`) without that one flag, so DevTools draws and the freeze can come back there. The flag is older than the blank DevTools, so WebView2 runtime 159 (installed 2026-12-20) is the likely trigger.

- **The tag went on a red `main`** (owner's call, 2026-12-22). After the merge, CI's Windows job failed three times on `main`, each time in other editor tests (the source highlight, the pane's first show, the minimap pictures), while Ubuntu and macOS passed, and the same tree had passed Windows on the branch. The tests waited for a parse or a paint with fixed times, which a busy runner can miss. The owner chose to tag and fix after: `v1.0.0-beta.1` is on `062118c`, and the fix is PR #17. The failures were in tests only: the release workflow runs none, and the downloads were built from the same tree.
- **The changelog heading is dated 2026-12-22,** the day of the tag, instead of 2026-12-21.

## T5: Final sweep

- **The fresh clone was built, not started in dev mode.** DEV-SETUP's `pnpm tauri dev` needs port 1420, which the owner's own dev server uses. The clone from GitHub was installed and built with `pnpm tauri build --no-bundle`, and the built app started with a scratch data folder.
- **The owner's checks ran on their own account,** as in T3: the README read as a stranger, the installer and the portable zip from the published release, Help > Release Notes, and drops at 125%.
- **The changelog gets a rule** (owner's request): a change a user can notice gets a line under `Unreleased` when it lands; tests, CI, refactors and docs for developers stay out. It is in the changelog's intro, and `AGENTS.md` points to it.
