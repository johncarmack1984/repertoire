# TypeScript and JavaScript

What the steps in SKILL.md mean in a TypeScript or JavaScript repository: finding references by binding, the public surface, test reports, and the measuring tools. The scripts named here live in `<skill>/scripts/typescript/` and read the repository without changing it.

## References by binding

Use the LSP tool where a TypeScript language server is configured: `findReferences` on the declaration, `incomingCalls` for functions and methods, `goToDefinition` to confirm which declaration a use resolves to. The LSP tool cannot rename, so the edits are yours, made from its list.

Where there is no language server (a fresh machine, a sandbox), use the script, which asks the TypeScript compiler the same question:

```sh
node <skill>/scripts/typescript/references.mjs --symbol linePrice --file src/pricing.ts
node <skill>/scripts/typescript/references.mjs --exports src/pricing.ts
```

`--symbol` lists each reference to the binding as `file:line:column` with its kind (definition, import, export, read, write), then every other occurrence of the same word in the tree: another scope's variable, a string, a comment, a doc. A rename by binding edits the first list and leaves the second alone. A name declared in more than one place needs `--file` (and `--line` if the file declares it twice); the script refuses to guess. It uses the repository's own TypeScript when that has the compiler API, and reads its `tsconfig.json`.

`--exports` lists each export of a module with the files that use it, test files counted apart, and marks every export with no consumer outside its file.

What a text search gets wrong and the compiler gets right:

- re-exports under another name (`export { linePrice as lineTotal }`) and namespace imports (`import * as pricing`, then `pricing.linePrice`);
- shorthand properties and destructuring (`{ linePrice }`), where renaming the binding changes an object's key;
- declaration merging (an interface and a namespace of one name) and overloads;
- a local variable or parameter that shadows the name.

What the compiler cannot see, so check the "same text" list by hand: names in strings (`vi.mock('./pricing.ts')`, `obj['linePrice']`, event names, serialized keys), dynamic imports built from strings, and names in docs and changelogs.

## The public surface

A package's public surface is what its entry points export and what its emitted declaration files say. An internal refactor leaves both unchanged. Build the declarations on the base and on the branch with the repository's own command (a `build:types` script, or `tsc --declaration --emitDeclarationOnly --outDir <dir>`), into directories outside the repository, and compare them:

```sh
node <skill>/scripts/compare-outputs.mjs <out>/types-base <out>/types-branch --label surface --record <out>/records/surface.json
```

The verdict counts the surface as one more check: identical, or NOT PROVEN.

## Imports and modules

- Type-only imports stay type-only (`import type`, or `import { type Line }`), so a move does not add a runtime import, or a cycle, that exists only for types.
- A barrel file (`index.ts` that re-exports) hides a move from consumers who import the barrel. Consumers who import the file directly need their imports updated, and the barrel needs its line moved.
- Moving a function into the module that declares its types can create a cycle when that module imports the old one. The measurement's cycle list shows it.
- The file extension in relative imports follows the repository (`./cart.ts`, `./cart.js`, or none); copy what the neighbors do.

## Types at their source

- Narrow the parameter's type instead of checking inside the body.
- Prefer `satisfies` to an assertion when a value must fit a type.
- Model alternatives as a discriminated union, so the checker proves each branch.
- Never `as any`, never a double assertion through `unknown`, never a non-null `!` to quiet the checker, never `@ts-expect-error` or `@ts-ignore` to get past an error the refactor caused, and never an `eslint-disable` comment. The measurement counts each of these per file.

## Test reports

Each runner writes a report file outside the repository; `compare-tests.mjs` reads Jest-shaped JSON and JUnit XML.

| Runner | Report flag |
|---|---|
| Vitest | `vitest run --reporter=json --outputFile=<out>/tests.json` (or `--reporter=junit`) |
| Jest | `jest --json --outputFile=<out>/tests.json` |
| Node's test runner | `node --test --test-reporter=junit --test-reporter-destination=<out>/tests.xml` |
| Mocha, Playwright, others | their JUnit reporter |

Through npm, put the flags after `--`: `npm test -- --reporter=json --outputFile=<out>/tests.json`. Keep the default reporter too when you want to see progress (`--reporter=default --reporter=json`).

## A differential wrapper

For step 3 of `../identical-output.md`, in a scratch commit: keep the old function under another name, route the call through a wrapper that runs both, and append to the log. A sketch, for pure functions of plain values:

```ts
import { appendFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

export function compared<A extends readonly unknown[], R>(name: string, before: (...args: A) => R, after: (...args: A) => R): (...args: A) => R {
  const log = process.env.REFACTORING_DIFF_LOG
  if (!log) throw new Error('set REFACTORING_DIFF_LOG to a file outside the repository')
  return (...args: A): R => {
    const expected = before(...args)
    const actual = after(...args)
    const same = Object.is(expected, actual) || isDeepStrictEqual(expected, actual)
    appendFileSync(log, same ? `ok ${name}\n` : `MISMATCH ${name} before=${String(expected)} after=${String(actual)}\n`)
    return expected
  }
}
```

`Object.is` tells `-0` from `0` and matches `NaN`; `isDeepStrictEqual` compares objects and arrays by value, numbers inside them included. For methods that change their owner's state, snapshot the state before and after each version on a copy of the owner, and compare the snapshots the same way.

## The measuring tools

`measure.mjs` runs pinned tools from a cache outside the repository, with its own configuration passed in; it never reads or changes the repository's lint configuration, `package.json`, or lockfile.

| Measure | Tool |
|---|---|
| cyclomatic, depth, params, statements, lines | ESLint core rules `complexity`, `max-depth`, `max-params`, `max-statements`, `max-lines-per-function`, each at threshold 0 so every function reports its value |
| cognitive | `eslint-plugin-sonarjs`, `cognitive-complexity` at threshold 0 |
| casts, nonNull, anyType, tsDirectives, lintDirectives, exports | a counting rule in `measure.eslint.config.mjs` |
| importsOut, importsIn, instability, inCycle, cycles | dependency-cruiser |
| duplicatedLines, duplicates | jscpd, blocks of 50 tokens or more |
| unusedExports, unusedFiles | knip, with the repository's knip config if it has one |

The TypeScript-only file measures:

- **casts**: type assertions (`x as T`, `<T>x`), not counting `as const`.
- **nonNull**: non-null assertions (`x!`).
- **anyType**: `any` written in a type.
- **tsDirectives**: `@ts-expect-error`, `@ts-ignore`, and `@ts-nocheck` comments.
- **lintDirectives**: `eslint-disable` comments of every form.

The versions are pinned in `scripts/typescript/package-lock.json`, and the self-test pins every measure's value on a planted project, so an upgrade that changes a number fails there first. `node <skill>/scripts/typescript/setup.mjs` installs them once into `~/.cache/repertoire-refactoring` (or `--cache DIR`, or `$REFACTORING_CACHE`); after that they run offline. `measure.mjs --ref <base>` measures a commit by exporting it to a temporary directory, so the working tree is never checked out or stashed.
