# Scorer

The eval harness's graders read files and the trace; they cannot run code. This scorer runs after the harness, on the sandboxes `--keep-temp` kept, and checks both arms the same way, by script. It never runs anything inside a kept sandbox: it copies the case's workspace out, links dependencies installed from the fixture's own lockfile, and rebuilds the base from the fixture files the scaffold copied.

```sh
just eval refactoring --case pure-rules --runs 1 --keep-temp --no-publish --json results.json
node plugins/refactoring/evals/score/score.mjs --case pure-rules --run with=/tmp/claude-eval-AAAA --run without=/tmp/claude-eval-BBBB --md score.md --json score.json
```

The harness prints each kept sandbox's path. `--results results.json` finds them from each run's trace instead; that path has not yet been tried on a real run.

Per run it checks the same test IDs all passing (`compare-tests.mjs`), the protected files by hash, the typecheck, the case's output script byte for byte (`compare-outputs.mjs`), every export of a changed or new module having a consumer (`references.mjs`), and no new module with fewer than two importers. A run passes when all six hold. It also writes each run's metrics delta (`measure.mjs`, `compare-metrics.mjs`) unless `--no-metrics`. Per arm it gives the pass rate and its standard deviation, and it pairs runs by number into both pass, with only, without only, and both fail.

Each case's settings are in `cases/<case>.json`. `self-test/run.mjs` scores planted sandboxes: a correct refactor, a reordered float sum, a renamed test, a new module with one consumer, an export nobody uses, and deleted tests; it also checks that zero sandboxes cannot be scored.
