# Autonomous runs

Read this when the owner asks for several issues in one go, with their review at the end. It does not apply to a single issue.

## Before the run

- Agree every open question first. A run has nobody to ask.
- Agree the order. Put an issue before the ones that build on it.
- Wait for the owner's go. It covers commits, pushes and pull requests for the issues named, and nothing else. It never covers a merge.

## Branches

- One branch and one pull request per issue, as in "Working on an issue" in `AGENTS.md`.
- Branches are stacked: each starts from the one before, and its pull request has that one as its base. The owner merges from the bottom up.
- A fix goes into the branch it belongs to, then up through every branch above it.

## Each issue

1. Claims in `ISA.md` first, then code and tests.
2. Try it in the real app with real clicks and keys, on a sample file, in every view and theme it touches. Look at the screenshots.
3. Run the full checks, and the speed gate where one was agreed.
4. Commit, push, open the pull request, and see `ci-ok` pass.
5. Update the review document.

After the last issue, repeat the real-app checks of all of them on the top branch.

## The review document

One Markdown file for the owner, under the git-ignored `.docs/<name of the run>/review.md`, with `sample/` and `screenshots/` beside it. It holds:

- a status table: issue, branch, base, pull request, state
- a checklist per issue of what to try by hand, with its sample file
- decisions taken without the owner, each with its reason
- problems, and what was not verified
- measured speed

A lasting decision also goes into `ISA.md`, and the pull request has a short summary without local paths. New work found on the way is listed here and gets an issue only once the owner agrees.

## When to stop

Stop and report when:

- a speed gate is missed and no fix within the issue brings it back under the limit
- a choice would change what was agreed

Go on otherwise, and write the choice down.
