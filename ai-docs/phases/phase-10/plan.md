# Phase 10: Ship

**Goal:** a stranger can install Flitmark, double-click a `.md` file, and trust it with a file someone else wrote.

## P10-T1: Launch handling

`tauri-plugin-single-instance` forwards arguments and working directory to the running app. Paths resolve against the second launch's directory.

**Done when:** launches from another folder with a relative path open the right file.

## P10-T2: Security review

Run `hostile.md` in the real app with Process Monitor and a packet capture. Review capabilities, CSP and every document-derived path, including the `<img>` tags Phase 9 draws (allowed attributes, address allowlist, no script or style from a document) and the paste and drop copy path (a folder inside the document's folder only). Phase 9.2 adds three more document-derived paths to review: KaTeX's output, Pele's diagram SVG, and the DOMPurify path for any SVG string.

**Done when:** no process starts, no SMB traffic appears, and the only network traffic is document images.

## P10-T3: Installer

Build NSIS with an opt-in `.md` and `.markdown` association.

**Done when:** a clean Windows run confirms the association appears only when ticked.

## P10-T4: First beta

Phase 9.4 wrote the workflow, the scripts and the release guide. Follow `docs/RELEASING.md` for `v1.0.0-beta.1`: tag, wait for the draft, then download and run the installer and the portable zip on a clean Windows.

**Done when:** the tag builds a draft with both artifacts and their checksums, and both run. The tag and the publishing each need the owner's go-ahead.

## P10-T5: Final sweep

The owner reads the README as a stranger and installs from it. Rerun every probe, close remaining fog, and set `phase: complete` for v1.

**Done when:** all claims are closed on evidence.
