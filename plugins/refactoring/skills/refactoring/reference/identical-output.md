# Identical output

Passing tests do not prove a refactor kept behavior. Dristi and Dwyer ran refactorings written by language models through differential fuzzing and found "about 21% of these non-equivalent refactorings remain undetected by the existing test suites". This protocol closes that gap where it can, says where it cannot, and ends in a verdict a script computes. Keep every raw report; type no count by hand.

All files below go in `<out>`, a directory outside the repository. Each script exits 0 on success, 1 on failure or when it checked zero items, and 2 on bad input; a check over zero items is a failure, never a pass.

## 1. Name the outputs and the paths

Write down the observable outputs of the code you will move: return values, state the owner keeps, what it prints, draws, sends, or stores. Then list every public option, setting, and user action that reaches it. A path missing from this list is a path the proof will not cover, so it goes in the report's "Not proven".

## 2. Baseline

On the base commit, from a clean tree, run the repository's suites with a reporter that writes a file outside the repository: JSON in Jest's shape, or JUnit XML (`typescript/typescript.md` has the flags per runner). That report fixes the test IDs. A red baseline stops the work.

After the refactor, run the same suites the same way, then compare:

```sh
node <skill>/scripts/compare-tests.mjs <out>/base-tests.json <out>/branch-tests.json --record <out>/records/tests.json
```

It passes when both reports have the same test IDs, every test passes in both, and none became skipped. The verdict also checks, from git, that no test file was added, changed, or deleted.

## 3. Differential check at the function boundary

During the work, in a scratch commit that is never pushed, keep the old and the new code side by side and route each call through a wrapper that runs both and compares the results: exact equality for every number (no tolerance; `-0` and `NaN` count), structural equality for every object, and the same state changes on the owner. The wrapper appends one line per call to `<out>/differential.log`:

```text
ok linePrice
MISMATCH memberDiscount before=0.30000000000000004 after=0.3
```

Run the suites and the scenarios with the wrapper on. A clean log proves the new code exact for every input those runs reach, and a mismatch names the function and both values. Lines starting with `#` are comments. Drop the scratch commit when done.

## 4. Output log at the system boundary

Write or reuse a script that drives the code through fixed scenarios (fixed inputs, a fake clock, fixed seeds) and prints each step's full state: every number at full precision (shortest round-trip decimal or hex float, never rounded), in a stable order. Run it on the base and on the branch, and compare the two logs byte for byte:

```sh
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/branch.log --record <out>/records/outputs.json
```

On a difference it prints the first one, with the line, the column, and both values. It also compares two directories file by file, for outputs that are files (rendered images, emitted declarations).

## 5. Controls

Two runs show the comparison can be trusted:

- **Control:** the base against itself, run twice. Identical, or the scenarios are not deterministic and no output comparison means anything.
- **Canary:** the base against a scratch copy with one deliberate change too small to see by eye (one unit in the last place of a constant, one branch flipped). The comparison must catch it.

```sh
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/base-again.log --label control --record <out>/records/control.json
node <skill>/scripts/compare-outputs.mjs <out>/base.log <out>/canary.log --expect-different --record <out>/records/canary.json
```

Revert the canary change before going on.

## 6. Verdict

```sh
node <skill>/scripts/verdict.mjs --records <out>/records --differential-log <out>/differential.log --repo . --base <base>
```

- **PROVEN** (exit 0): the same test IDs all pass with none newly skipped, no test file changed, the differential log is clean, the output logs are identical, the control is identical, and the canary was caught.
- **PARTLY PROVEN** (exit 3): the tests and the test files hold, nothing failed, and some checks were not run; it names them.
- **NOT PROVEN** (exit 1): anything else, including any check over zero items.

Quote the verdict line as printed. When the verdict is not PROVEN, the report says so and says what is missing; it never claims identity the script did not give.

## 7. What this does not prove

Paths no test or scenario reaches, platforms and hardware not run, timing, and concurrency. The verdict prints this reminder; name the specific gaps in the report's "Not proven" and in one line of the PR body.
