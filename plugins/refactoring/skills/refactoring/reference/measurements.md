# Measurements

The numbers are evidence, not targets. Each one stands alone; there is no composite score, because one number invites gaming it. The repository's own lint, typecheck, tests, and build are the gates, and these numbers only describe what a change did to the code a reader carries.

## The metrics file

A language's measuring script (`scripts/typescript/measure.mjs` for TypeScript and JavaScript) writes one JSON file per ref, schema `refactoring/metrics@1`: the ref and commit measured, the tool versions, an `errors` list of anything it could not measure, a list of entities, and named lists. An entity is a function, a file, or a module, with an ID such as `src/cart.ts#Cart.total` and its measures. `compare-metrics.mjs` reads two such files and works for any language that writes the schema.

## Per function

- **cyclomatic**: the number of paths through the function, one plus each branch, loop, `case`, and short-circuit operator. Roughly the number of tests needed to reach every path.
- **cognitive**: how hard the function is to follow, by SonarSource's measure: each break in linear flow costs one, plus one more for each level of nesting it sits in. Closer to reader load than cyclomatic, since nested branches cost more than flat ones.
- **depth**: the deepest nesting of blocks.
- **params**: the number of parameters.
- **statements**: the number of statements.
- **lines**: the lines of the function, blank lines and comments left out.

## Per file

- **exports**: the names the file exports.
- **functions**: the functions measured in the file.
- **duplicatedLines**: lines in blocks that also appear elsewhere, at 50 tokens or more.
- Language files add their own, such as TypeScript's count of casts and suppressions (`typescript/typescript.md`).

## Per module

- **importsOut**: the local modules this one imports.
- **importsIn**: the local modules that import this one.
- **instability**: importsOut divided by the sum of both, from 0 (everything depends on it, it depends on nothing) to 1 (it depends on others, nothing depends on it).
- **inCycle**: 1 when the module is part of an import cycle.

## Lists

- **cycles**: each import cycle, as `a → b → a`.
- **unusedExports**: exports no other file uses.
- **unusedFiles**: files nothing imports.
- **duplicates**: each pair of duplicated blocks, as `a:1-10 = b:1-10`.

## Reading a delta

`compare-metrics.mjs before.json after.json` prints three sections.

- **The totals table** gives, for each kind and measure, the sum and the maximum before and after, plus the count of entities. The maximum is the worst function, file, or module; a refactor that spreads one hard function over three easy ones lowers the maximum and may raise the sum and the count, and that is usually the point.
- **Entities that changed** lists every entity added, removed, or changed, with each measure that moved. A moved or renamed function shows as removed and added unless it is paired with `--rename OLD=NEW`; pair it, so its old and new measures sit on one row.
- **Lists** gives each list's size before and after and the items new to it. A new cycle, a new unused export, or a new duplicated block is a finding, whatever the totals say.

Then **Rose** lists every measure that went up. Each one is named in the report or the PR body with its reason, or the step that raised it is reverted.

## What a good refactor usually shows

- Extracting rules from a method lowers the method's cognitive complexity and depth, and raises the function count. The new functions' parameters rise, because they now take what they used to read from their owner; that rise is the point of rule 6 and is named as such.
- Moving a function to its owner's module lowers the old module's importsOut, and may remove a cycle.
- Deleting an old path after migrating its callers lowers exports and unused exports.
- Merging near-copies lowers duplicatedLines; if it raises a function's params past what each copy needed, check rule 7 first.

## What a bad one usually shows

- A new module whose only consumer is the module it came from: one more file, one more import, nothing lower.
- duplicatedLines up: code copied instead of moved.
- A new item in unusedExports: an export added for later.
- A new cycle: the moved code still reaches back into its old home.
- Nothing lower at all: the diff moved code without making anything easier to read. Revert it.
