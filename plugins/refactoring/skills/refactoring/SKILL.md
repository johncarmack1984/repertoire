---
name: refactoring
description: Refactor existing code without changing its behavior, and prove it. Classifies the request first, pins current behavior with named tests, moves code by binding rather than by text, measures the change, checks that outputs stay identical, and cuts the work into pull requests a strict maintainer accepts. Use when asked to refactor, restructure, extract, move, inline, rename, split, decouple, or clean up code, when a reviewer asks for a different structure, or before a fix that a refactor would make easy. Declines or splits out features, bug fixes, upgrades, and formatting-only changes. The measurement and reference scripts cover TypeScript and JavaScript; the method holds in any language.
license: MIT
allowed-tools: Read, Edit, Write, Glob, Grep, LSP, Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git ls-files:*), Bash(git grep:*), Bash(npm test:*), Bash(npm run:*), Bash(pnpm test:*), Bash(pnpm run:*), Bash(yarn test:*), Bash(yarn run:*), Bash(node:*)
---

# Refactoring

A refactor changes how the code is built and never what it does. Adding behavior is separate work, never done in the same change. This skill takes a refactor from the request to pull requests a strict maintainer merges, and backs every claim with a number a script computed.

`<skill>` below is the directory that holds this file. The scripts need Node 22.12 or later and run as `node <skill>/scripts/...`. The TypeScript ones install their pinned tools once into `~/.cache/repertoire-refactoring` (that first run needs the npm registry), and none of them writes into the repository.

## The contract

- Structure changes; behavior does not.
- One kind of change at a time: no fix, feature, or upgrade rides inside a refactor.
- Every claim is measured, or it is not made.

## 1. Classify the request before any edit

| The request is | Do |
|---|---|
| Structural: extract, inline, move, rename, split, merge, reorder, change a signature with all its callers, remove dead code | Do it, by the steps below |
| A behavior change or a bug fix, however small | Leave it out; say what it is and where it goes (an issue, or its own commit after the refactor) |
| A feature, a dependency or framework upgrade, or formatting only | Decline here and name the workflow that fits |
| A mix | Do the structural part; leave the rest out and say so in the report |

A bug found on the way is reported, not fixed. Never edit a test to make a change look preserved.

## 2. Learn the bar

Read these before planning:

- The repository's own rules: CONTRIBUTING, AGENTS.md, CLAUDE.md, and its lint, typecheck, test, and build commands. Those commands are the gates; this skill's scripts only measure.
- Reviewer lens skills for this repository: skills named `*-lens` whose description names it.
- The maintainers' recent review comments on the area, and the last merged refactors there. They show which way the code is moving, and a plan that undoes them gets refused.

## 3. Pin

- Find the tests that cover the code you will touch, and name and count them by test ID: run the suite on the base with a JSON or JUnit reporter writing outside the repository, and keep the report.
- A red baseline stops the work. Report it.
- Where no test covers the code, write characterization tests first, through the code's real callers, as their own step.
- Where an output is invisible to the tests (rendering, animation, a float total, timing), set up the output log from `reference/identical-output.md` before the first move.
- A type check and a lint pass are not a pin.

## 4. Plan

Write one context line, then numbered plain steps. Each step is one named refactoring from `reference/catalog.md`; it names the file that will own the code and why the code belongs there, and the evidence that behavior holds after it. Run the reviewer lenses on the plan. When the direction is an outside maintainer's call, the plan goes to them before any code (`reference/pull-requests.md`).

## 5. Edit by binding

- Before every move, rename, or signature change, list every reference to the symbol:
  - with the LSP tool's `findReferences` and `incomingCalls`, where a language server is configured;
  - otherwise with `node <skill>/scripts/typescript/references.mjs --symbol NAME --file PATH`, which also lists the same text where it is not the binding (another scope's variable, a string, a doc). Leave those alone.
- Before adding or removing an export, `node <skill>/scripts/typescript/references.mjs --exports PATH` lists each export's consumers and marks the ones with none.
- Replace text only where the reference list is complete.
- After each step, run the repository's typecheck and the pinned tests. A step that goes red is undone, not patched forward.

## 6. Decisions that change the edit

| When | Do | Not |
|---|---|---|
| A new API replaces an internal one | Move every caller and delete the old path in the same change | A shim, alias, or deprecated copy left beside it; expand and contract only across a published boundary |
| Code moves out of a class or module | Put it beside the types it works on, in a module that already exists; the owner stays the only writer of its state | A new module with one consumer, or a moved function that writes the owner's state |
| A moved function needs a value | Pass the value in; return a value or an action the owner applies | `this`, a callback into the owner, or a store read inside the function |
| Two near-copies | Keep both, or extract only what is the same, with their inputs kept apart | A shared helper on the second copy that merges different inputs |
| A new module or interface | Hide more than it exposes; give every export a consumer | A pass-through layer, or exports kept for later |
| A subscription or listener | State who owns it: the owner it dies with, or the one that removes it on teardown | A subscription nobody owns |
| A name | Say what the thing is or does; a mutator says it mutates | `xxxAt`, `somethingOf`, `Helper`, `Utils`, `Data`, `Info`, abbreviations |
| The type checker objects | Fix the type at its source: narrow the parameter or change the declaration | A cast to the escape type, a double cast, a guard that only quiets the checker, a lint rule turned off |

`reference/doctrine.md` gives the reasons, and `reference/typescript/doctrine.md` a right and a wrong example for each.

## 7. Measure

Before the first edit and after the last, with `<out>` a directory outside the repository (the scripts refuse one inside it):

```sh
node <skill>/scripts/typescript/measure.mjs --ref <base> --out <out>/before.json
node <skill>/scripts/typescript/measure.mjs --out <out>/after.json
node <skill>/scripts/compare-metrics.mjs <out>/before.json <out>/after.json --rename OLD=NEW --md <out>/delta.md
```

Pair each moved or renamed function with `--rename` so the delta compares it with its old self. Every measure listed under "Rose" is named in the report with its reason, or the step that raised it is reverted. A diff that lowers nothing a reader carries is not worth sending. `reference/measurements.md` says what each number means.

## 8. Prove

Run the protocol in `reference/identical-output.md`, then let the script give the verdict:

```sh
node <skill>/scripts/compare-tests.mjs <out>/base-tests.json <out>/branch-tests.json --record <out>/records/tests.json
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/branch.log --record <out>/records/outputs.json
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/base-again.log --label control --record <out>/records/control.json
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/canary.log --expect-different --record <out>/records/canary.json
node <skill>/scripts/verdict.mjs --records <out>/records --differential-log <out>/differential.log --repo . --base <base>
```

The verdict is PROVEN, PARTLY PROVEN (it names what is missing), or NOT PROVEN. Report it as the script printed it. Never type a count or a verdict by hand, and never claim more identity than the verdict gives.

## 9. Slice and gate

Cut the work into the smallest pull requests that each stand alone, and run the reviewer lenses at three gates: on the plan, on each slice before its pull request opens, and on each round of review before each push. `reference/pull-requests.md` has the slicing, the body, and the gate.

## 10. Report

End with these six parts, in this order:

1. **Refactor**: the operations, the symbols, the files.
2. **Preserved**: the behavior that held, and what held it (tests by ID, the output log, the differential check).
3. **Validation**: the exact commands run and the counts parsed from their reports.
4. **Measured**: the delta table, and each rise with its reason.
5. **Not proven**: what no test or scenario reached (paths, platforms, timing).
6. **Deferred**: what was left out (fixes, features, behavior changes) and where each goes.

## Stop when

- The baseline is red.
- Behavior depends on paths neither the tests nor the output check reach. Report it; do not claim it.
- A large change's direction is the maintainer's, and they have not confirmed it.
- The work needs a behavior change. Finish or revert the refactor first.

## References

Read the ones the task needs, in the same turn:

- `reference/doctrine.md`: the fourteen rules, each with its reason and source.
- `reference/catalog.md`: the refactorings this work uses most, each with its safety check.
- `reference/measurements.md`: what each measure means and how to read a delta.
- `reference/identical-output.md`: the proof protocol.
- `reference/pull-requests.md`: plans, slices, rounds, bodies, and the lens gate.
- `reference/sources.md`: where each part comes from.
- `reference/typescript/typescript.md`: bindings, the public surface, test reports, and the tools, for TypeScript and JavaScript.
- `reference/typescript/catalog.md`: the TypeScript steps of each refactoring.
- `reference/typescript/doctrine.md`: a right and a wrong TypeScript example for each rule.
