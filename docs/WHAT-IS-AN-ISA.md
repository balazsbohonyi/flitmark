# What is an ISA?

Flitmark keeps a file called [`ISA.md`](../ISA.md) at the root of the repo, and the rest of the docs talk about "claims", "probes" and "closing" them. This page explains what that file is, where the idea comes from, and how to read it.

## Where the idea comes from

ISA stands for **Ideal State Articulation**. The idea comes from [Daniel Miessler](https://danielmiessler.com), who described it in his post [The Entire Game for AI Is Articulation of Ideal State](https://danielmiessler.com/blog/ai-ideal-state-articulation) (July 2026).

His argument, in short: when you hand work to an AI, the hard part isn't telling it _how_ to do something. It's describing clearly _what_ the finished result should be. In his words, the shift is to "not HOW a thing should be done, but rather WHAT should be done". Most failures come from the gap between what we say and what we only have in our heads, from "assuming that the receiver has the same idea in their mind as the one in ours".

So instead of a pile of separate specs, plans, PRDs and to-do files, he keeps one document per project that writes down the ideal state as a list of specific, testable statements, called **claims**. The work then climbs toward that state, one closed claim at a time.

The part that makes it more than a spec is that every claim says how to check it. As he puts it: "Every claim names the exact command that would prove it false, which means the spec IS the test suite." The same file is the requirements, the current progress and the test plan.

Read the original post for the full reasoning and his examples.

## How Flitmark uses it

Flitmark follows the same idea, with its own conventions. The rules live in [`ai-docs/standards/isa.md`](../ai-docs/standards/isa.md); this is the short version.

### The words

- **Goal.** The owner's original request, quoted word for word at the top, so the intent never drifts.
- **Claim.** One testable statement about how Flitmark must behave, with an ID such as `ISC-1`. For example: _"Saving an unedited file never changes a byte."_
- **Probe.** The one check that could prove a claim false: a test command, a screenshot, or (rarely) a person's verdict.
- **Closed.** A claim is closed (`[x]`) only when its probe has passed. Never on someone's word.
- **Anti claim.** A claim that starts with `Anti:` describes something that must _never_ happen, such as an edit changing bytes outside its range.
- **Fog.** Something we know matters but can't yet state well enough to test. It waits under "Not yet specified" until it becomes a claim or is dropped.

### What's in the file

| Section                 | What it holds                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Problem, Vision, Goal   | Why Flitmark exists and what it should feel like when it's done                                |
| Out of Scope            | What Flitmark deliberately doesn't do                                                          |
| Principles, Constraints | The rules every feature has to respect, such as the speed targets                              |
| Not yet specified       | The open fog                                                                                   |
| Test Strategy           | One row per claim: how it's checked, the pass threshold and the tool that runs it              |
| Features                | The claims themselves, grouped into features (`F0` holds the rules that cut across everything) |
| Decisions               | Dated notes on non-obvious choices, including dead ends so nobody retries them                 |
| Learning                | What we thought, what proved it wrong, and what we check now                                   |
| Verification            | The evidence each closed claim was closed on                                                   |
| Remaining Work          | Follow-ups that don't belong to a claim yet                                                    |

The `progress` line at the top, such as `1556/1560`, counts how many claims are closed.

### How it changes

- **A new feature** gets its claims and their probes written down _before_ any code.
- **A bug** reopens the claim that should have caught it, or adds a new one. Its probe has to fail first, so we know the probe can catch the bug.
- **A failing probe** raises one question: is the code wrong, or the claim? Wrong code gets fixed. Loosening a claim just to make it pass is never allowed.
- **Claim IDs never change.** A dropped claim stays as a marked tombstone, and new claims take the next free number.

`pnpm check` runs [`scripts/check-isa.mjs`](../scripts/check-isa.mjs), which fails the build if the progress count is wrong, an ID repeats, or a claim has no Test Strategy row.

## Why bother

For a project built largely with AI agents, the ISA is what keeps everyone, human or AI, honest about what "done" means. A claim either has passing evidence or it doesn't. And when a change breaks something that used to work, there's a claim and a probe that says so.
