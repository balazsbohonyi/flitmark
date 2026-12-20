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
