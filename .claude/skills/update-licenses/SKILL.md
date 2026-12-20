---
name: update-licenses
description: Rebuild and check Flitmark's list of third-party software and licenses (the Licenses dialog, src/features/licenses/licenses.csv). Use after adding, removing or upgrading an npm package or a Rust crate, adding a font or an icon set, or before a release.
---

# Update the third-party licenses

The Licenses dialog in About Flitmark shows `src/features/licenses/licenses.csv`: every npm package, crate, font and icon set that ships, with its version, license and two https addresses. The Rust command `open_license_link` opens only addresses found in that file, so a row that is wrong or missing is also a link that does not open.

## Done means

- `node scripts/build-licenses.mjs --check` exits 0 (the CSV is what a fresh run writes).
- Every direct dependency in `package.json` (`dependencies`) and `src-tauri/Cargo.toml` (`[dependencies]`) has a row; `pnpm test:web tests/features/licensesData.test.ts` passes.
- No row says `UNKNOWN`, and each address in the rows you touched opens the right page.
- `node scripts/build-notices.mjs --check` exits 0. `THIRD-PARTY-NOTICES.txt` holds the full text of every row and ships in both downloads; run the script without `--check` after the CSV changes.

## How it is built

`scripts/build-licenses.mjs` merges three sources and sorts the result by name (a leading `@` ignored), then version:

1. `pnpm licenses list --prod --json` for the npm tree that ships, plus `tailwindcss` and `tw-animate-css`, whose text ends up in the stylesheet.
2. `cargo tree -e normal --target x86_64-pc-windows-msvc` for the crates of the Windows release build. Build scripts and test code are left out.
3. `scripts/licenses-extra.csv` for what no package manager knows (icon sets, drawings). Same five columns; a row there replaces a generated row with the same name and version.

A license address is the SPDX page of the first license in the expression (`MIT OR Apache-2.0` gives the MIT page). When the license is not an SPDX id, or no address is known, it is the software's own page.

## When something is off

- **A package has no license** (`UNKNOWN`): the script lists it and stops. Read the package's own license file, then add a row for that name and version to `licenses-extra.csv` with the license and a working https address.
- **A package ships no license text:** `build-notices.mjs` lists it and stops. Put the text from its repository in `scripts/license-texts/` and name it, with where it came from, in `sources.json` there.
- **A new font or icon set** that is not an npm package: add a row to `licenses-extra.csv`, and add its license text to `public/fonts-LICENSE.txt` or `public/file-icons-LICENSE.txt` as the others are.
- **A new platform** (macOS, Linux): the crate list covers Windows only. Change `--target` in the script, or run `cargo tree --target all`, and say so in the commit.
- **A homepage address is wrong or dead**: put the corrected row in `licenses-extra.csv`; do not edit the generated CSV by hand, the next run would undo it.

## Before a release

Run the script, read `git diff --stat src/features/licenses/licenses.csv`, and open a few of the new links. A new license family (anything but MIT, Apache-2.0, ISC, BSD, Zlib, OFL, Unicode, MPL, CC0, BSL, 0BSD, Unlicense) needs a look at its terms before shipping.
