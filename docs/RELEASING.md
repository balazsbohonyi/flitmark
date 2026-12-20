# Releasing

Pushing a version tag builds the downloads and puts them in a **draft** release on GitHub. Nothing is public until you publish that draft by hand.

Versions look like `1.0.0`, or `1.0.0-beta.1` for a beta. Every version with a hyphen becomes a prerelease.

## Before the first release

Try the workflow once with a tag you throw away. See [A test run](#a-test-run).

The first version, `1.0.0-beta.1`, is already set in every file and has its changelog section. In the steps below, only give that section its date.

## Steps

The steps are the same for a beta and a stable version. Run them on an up-to-date `main`.

1. **Set the version** in all five files that have it:

   ```powershell
   pnpm release:version 1.0.0-beta.2
   ```

2. **Write the changelog.** In [`CHANGELOG.md`](../CHANGELOG.md), move what is under `Unreleased` to a new section below it, with today's date:

   ```markdown
   ## 1.0.0-beta.2 — 2027-01-15
   ```

   Then read what the release page will say. This fails while the section is missing, empty or without a date:

   ```powershell
   pnpm release:notes 1.0.0-beta.2
   ```

3. **Check everything:**

   ```powershell
   pnpm check; pnpm check:rust; pnpm test:web; pnpm test:rust
   ```

4. **Commit, push, and wait for CI** to pass on that commit.

5. **Tag and push the tag:**

   ```powershell
   git tag v1.0.0-beta.2
   git push origin v1.0.0-beta.2
   ```

6. **Wait for the Release workflow.** It stops at once if the tag and the version files differ or the notes are not ready.

7. **Check the draft**, as below.

8. **Publish it** with the button on the release page.

### Beta and stable

- **A beta** is marked as a prerelease. GitHub never calls it the latest version.
- **A stable version** has no hyphen and becomes the latest release when you publish it. Give it its own changelog section, which covers everything since the last stable version.

## Checking the draft

Open the draft on the [releases page](https://github.com/balazsbohonyi/flitmark/releases). Only you can see it.

- The notes are the changelog section of this version.
- **Pre-release** is ticked for a beta and not for a stable version.
- There are three files: `Flitmark_<version>_x64-setup.exe`, `Flitmark_<version>_x64-portable.zip` and `SHA256SUMS.txt`.

Download all three and compare the checksums:

```powershell
Get-FileHash .\Flitmark_*
Get-Content .\SHA256SUMS.txt
```

Then try them:

- Install with the setup file, open a document, and check the version in **Help > About Flitmark**.
- Unpack the zip to a new folder and start the app. A `data` folder appears beside it.

## A test run

Use a version nobody will mistake for a real one, on a branch of its own:

```powershell
git switch -c release-test
pnpm release:version 0.0.0-test.1
```

Add a dated `0.0.0-test.1` section to the changelog, commit, and push the tag:

```powershell
git commit -am "Test the release workflow"
git tag v0.0.0-test.1
git push origin v0.0.0-test.1
```

Check the draft, then remove every trace:

```powershell
gh release delete v0.0.0-test.1 --yes
git push origin --delete v0.0.0-test.1
git tag -d v0.0.0-test.1
git switch main
git branch -D release-test
```

## Undoing a bad tag

**Not published yet.** Delete the draft and the tag, fix the problem, and tag again:

```powershell
gh release delete v1.0.0-beta.2 --yes
git push origin --delete v1.0.0-beta.2
git tag -d v1.0.0-beta.2
```

If the workflow failed before it made a draft, the first command says that there is no release. Carry on with the other two.

**Already published.** Leave the tag alone, since people may have that version. Fix the problem and release the next number. If the download is harmful, delete its files from the release page and say why in the notes.

## Building the downloads by hand

The workflow runs the same commands you can run here:

```powershell
pnpm tauri build --bundles nsis
pnpm release:zip
pnpm release:checksums release/Flitmark_1.0.0-beta.2_x64-portable.zip
```
