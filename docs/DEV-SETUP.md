# Developer setup

How to build and run Flitmark from source on Windows. For what the app does, see the [README](../README.md).

## Tools

| Tool                      | Version                      | Where it is set                          |
| ------------------------- | ---------------------------- | ---------------------------------------- |
| Windows                   | 11                           |                                          |
| Node.js                   | 22.18 or newer (24 in CI)    | `engines` in `package.json`              |
| pnpm                      | 10.30.3                      | `packageManager` in `package.json`       |
| Rust                      | 1.90 or newer, MSVC, stable  | `rust-version` in `src-tauri/Cargo.toml` |
| Microsoft C++ Build Tools | Desktop development with C++ |                                          |
| WebView2 runtime          | any, and Windows 11 has it   |                                          |

1. **C++ Build Tools.** Run the [installer](https://visualstudio.microsoft.com/visual-cpp-build-tools/) and pick **Desktop development with C++**. Skip this if Visual Studio is installed with that workload.

2. **Rust.** Install it with [rustup](https://rustup.rs/) and keep the host it offers, `x86_64-pc-windows-msvc`. With an older Rust, run `rustup update`.

3. **Node.js.**

   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```

4. **pnpm.** Any pnpm 10 will do: inside the project it switches to the pinned version by itself.

   ```powershell
   npm install -g pnpm@10
   ```

Open a new terminal and check them:

```powershell
node --version; pnpm --version; rustc --version
```

You don't need `cargo tauri` or WiX. The Tauri command comes with `pnpm install`, and the only installer is an NSIS one, whose tools Tauri downloads itself.

## First run

```powershell
git clone https://github.com/balazsbohonyi/flitmark.git
cd flitmark
pnpm install
pnpm tauri dev
```

The first start compiles all the Rust code and takes a few minutes. Later starts take seconds.

A dev build uses the **same data folder as an installed Flitmark**, `%APPDATA%\com.balazsbohonyi.flitmark`. To keep your own session out of it, point it somewhere else first:

```powershell
$env:FLITMARK_DATA_DIR = "$env:TEMP\flitmark-dev"
pnpm tauri dev
```

The page is served on port 1420. If something else has that port, the start fails and says so.

## Everyday commands

| Command              | What it does                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm tauri dev`     | The app, reloading as you edit                                                                  |
| `pnpm dev`           | The interface alone in a browser, at `http://localhost:1420`, with a stand-in for the Rust side |
| `pnpm check`         | Types, lint, formatting, and the project's own rules                                            |
| `pnpm check:rust`    | Rust formatting and Clippy                                                                      |
| `pnpm test:web`      | The TypeScript and Vue tests. Add a path to run one file                                        |
| `pnpm test:rust`     | The Rust tests                                                                                  |
| `pnpm format`        | Formats everything Prettier covers                                                              |
| `pnpm tauri build`   | The release app and its installer                                                               |
| `pnpm ui:add <name>` | Adds a shadcn-vue component. Never edit those by hand                                           |
| `pnpm icons`         | Rebuilds the app icons                                                                          |

A change is finished when `pnpm check` and `pnpm check:rust` both pass.

`pnpm tauri build` writes two things:

- `src-tauri/target/release/flitmark.exe`, the app
- `src-tauri/target/release/bundle/nsis/Flitmark_<version>_x64-setup.exe`, the installer

The installer's file association lives in `src-tauri/windows/hooks.nsh`. `tests/installer/hooks.test.ts` compiles it into a small test installer and runs it against a throwaway registry key, never your own associations. It needs `makensis`, which Tauri downloads with the first `pnpm tauri build`; until then the test is skipped. Set `MAKENSIS` to use another copy.

## Environment variables

| Variable                   | What it does                                                                      |
| -------------------------- | --------------------------------------------------------------------------------- |
| `FLITMARK_DATA_DIR`        | Keeps settings, themes and the session in this folder. It wins over portable mode |
| `FLITMARK_LINKS_ON_RENAME` | `ask`, `update` or `never`: what a rename does to the links, for this run only    |

One Flitmark runs for each data folder. A dev build without `FLITMARK_DATA_DIR` uses the same folder as an installed Flitmark, so it hands its files to that one and ends while it is open.

The other `FLITMARK_` names in the code belong to the perf harness, which sets them itself.

## A portable dev build

An empty file named `flitmark.portable` beside the exe turns on portable mode. The data then lives in a `data` folder next to it.

```powershell
pnpm tauri build --no-bundle
New-Item src-tauri\target\release\flitmark.portable
src-tauri\target\release\flitmark.exe
```

Delete the file to go back. To build the real portable zip, run `pnpm release:zip` after a release build. It lands in `release/`.

## Measuring speed

```powershell
pnpm perf startup
pnpm perf all --runs 5
```

The harness makes a release build, starts it once for every run and lets the app time itself. Results go to `perf-results/`. Windows open and close while it works, so leave the mouse and keyboard alone. `pnpm perf` without a name lists every scenario.

Large test documents are generated, not committed. `pnpm fixtures` writes them to `tests/fixtures/generated/`.

## Icons

The two drawings in `scripts/icons/` are the source: `icon-small.svg` for the smallest size and `icon.svg` for the rest. After changing one:

```powershell
pnpm icons
```

That rewrites `src-tauri/icons/` and `src/assets/icon.png`. Commit them together with the drawing, because a test compares them.

### An old icon still shows

1. Make Cargo put the new icon in the app:

   ```powershell
   cargo clean --manifest-path src-tauri/Cargo.toml -p flitmark
   ```

   Then build again.

2. If the files in `src-tauri/icons/` are right and Windows still shows the old one, its icon cache is stale. Refresh it:

   ```powershell
   ie4uinit.exe -show
   ```

   An icon pinned to the taskbar keeps its own copy, so unpin it and pin it again.

## Third-party licenses

After adding or removing a package, rebuild the list the app shows and the notices the downloads carry:

```powershell
node scripts/build-licenses.mjs
node scripts/build-notices.mjs
```

## Finding your way around

- [Architecture](../ai-docs/architecture/architecture.md): how the parts fit together
- [ISA](../ISA.md): what must be true, as checkable claims
- [Standards](../ai-docs/standards/): how Rust, Vue and TypeScript are written here
- [Releasing](RELEASING.md): how a version gets out
