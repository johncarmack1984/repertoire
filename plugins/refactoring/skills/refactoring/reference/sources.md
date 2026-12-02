# Sources

The doctrine is this skill's own wording of ideas from the sources below, with citations; it quotes at most one short line from any of them. Trail of Bits' skills are licensed CC-BY-SA, so this skill takes ideas from them and none of their words. Where a part is this skill's own reading rather than a source's, the table says so.

## Where each part comes from

| In this skill | From |
| :-- | :-- |
| The contract and step 1, the request gate | Kent Beck's two hats as Martin Fowler tells them; Beck's rules for agents in BPlusTree3; the request gate of the .NET team's `csharp-refactoring` skill |
| Step 2, learning the bar | This skill's own reading; the reviewer lenses that `build-review-lens` in this marketplace builds |
| Step 3, pinning | Michael Feathers on characterization tests and seams; Fowler's Self Testing Code; the refactoring playbook in Lauren Tan's pstack |
| Step 4, the plan | pstack; the plan-before-code shape is this skill's own reading of maintainers' reviews |
| Step 5, editing by binding | Fowler's fragment of 2026-02-13; the .NET skill; JetBrains' `refactoring-code` skill; the TypeScript compiler API |
| Step 6 and `doctrine.md` | The sources named under each rule |
| Step 7 and `measurements.md` | The tools below; the choice of measures, reading each at threshold 0, and no composite score are this skill's own; cognitive complexity is SonarSource's measure |
| Step 8 and `identical-output.md` | The verify step of Anthropic's `code-modernization` plugin (nothing run is not a pass); Dristi and Dwyer on refactorings that tests miss; Trail of Bits' rule that a checker over zero items fails; the canary and the control are this skill's own |
| Step 9 and `pull-requests.md` | Maintainers' code reviews (below); Anthropic's `pr-review-toolkit` as a second opinion; the body's limits and the lens gate are this skill's own |
| Step 10, the report | The report contract of the .NET skill, reordered |
| `catalog.md` | Fowler's refactoring catalog, names and intent; the safety checks and TypeScript steps are this skill's own |
| The evals | Claude Code's plugin evals; Trail of Bits' code-improver evals (results checked by script, fixtures kept out of the repository the agent sees); Anthropic's `skill-creator` (with-skill against without-skill, the delta table as acceptance); the .NET skill's paired counts |

## Quotations

Each source gives at most one.

- Fowler, Workflows of Refactoring: "You can only wear one hat at a time" (`doctrine.md`, rule 1).
- Beck, BPlusTree3's rules for agents: "Never mix structural and behavioral changes in the same commit" (`doctrine.md`, rule 1).
- Metz, The Wrong Abstraction, through Apollo's Rust handbook: "Duplication is far cheaper than the wrong abstraction" (`doctrine.md`, rule 7).
- Dristi and Dwyer: "about 21% of these non-equivalent refactorings remain undetected by the existing test suites" (`identical-output.md`).

## The canon

- Martin Fowler, refactoring.com and its catalog. https://refactoring.com/ and https://refactoring.com/catalog/
- Martin Fowler, Workflows of Refactoring (2014). https://martinfowler.com/articles/workflowsOfRefactoring/fallback.html
- Martin Fowler, Definition of Refactoring (2004). https://martinfowler.com/bliki/DefinitionOfRefactoring.html
- Martin Fowler, An example of preparatory refactoring (2015), which carries Beck's "make the change easy, then make the easy change". https://martinfowler.com/articles/preparatory-refactoring-example.html
- Martin Fowler, Self Testing Code (2014). https://martinfowler.com/bliki/SelfTestingCode.html
- Martin Fowler, Fragments: February 13 (2026), on models as a slow way to rename. https://martinfowler.com/fragments/2026-02-13.html
- Danilo Sato, Parallel Change (2014). https://martinfowler.com/bliki/ParallelChange.html
- Kent Beck, BPlusTree3's rules for Claude, the Tidy First section. https://github.com/KentBeck/BPlusTree3/blob/main/rust/docs/CLAUDE.md
- Kent Beck, Coupling and Cohesion (2024). https://newsletter.kentbeck.com/p/coupling-and-cohesion
- Michael Feathers, Working Effectively with Legacy Code; the InformIT excerpt on seams. https://www.informit.com/articles/article.aspx?p=359417&seqNum=2
- John Ousterhout, A Philosophy of Software Design: deep and shallow modules, pass-through methods, information leakage. https://web.stanford.edu/~ouster/cgi-bin/book.php
- Sandi Metz, The Wrong Abstraction (2016). https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction
- The Mikado Method. https://www.methodsandtools.com/archive/mikado.php

## Skills and handbooks

- The .NET team, `csharp-refactoring`, its eval stimuli, and its published paired runs. https://github.com/dotnet/skills/blob/main/plugins/dotnet/skills/csharp-refactoring/SKILL.md and https://github.com/dotnet/skills/blob/main/tests/dotnet/csharp-refactoring/eval.yaml
- Apollo GraphQL, `rust-best-practices` and the Rust handbook behind it, the model for a thin skill over a handbook; section 1.8 on unwinding abstractions. https://github.com/apollographql/skills/tree/main/skills/rust-best-practices and https://github.com/apollographql/rust-best-practices
- Anthropic, `code-modernization`, its verify step. https://github.com/anthropics/claude-plugins-official/tree/main/plugins/code-modernization
- Anthropic, `pr-review-toolkit`. https://github.com/anthropics/claude-plugins-official/tree/main/plugins/pr-review-toolkit
- Anthropic, `skill-creator`. https://github.com/anthropics/skills/tree/main/skills/skill-creator
- Trail of Bits, `code-improver`, its evals, and the contributor guide's rule on checkers over zero items. https://github.com/trailofbits/skills/tree/main/plugins/code-improver and https://github.com/trailofbits/skills/blob/main/AGENTS.md
- typescript-eslint, the `types-not-workarounds` and `code-clarity` skills mined from its review history. https://github.com/typescript-eslint/typescript-eslint/tree/main/.agents/skills
- JetBrains, `refactoring-code`. https://github.com/JetBrains/skills/blob/main/refactoring-code/SKILL.md
- Lauren Tan, pstack, the refactoring playbook. https://github.com/cursor/plugins/blob/main/pstack/skills/poteto-mode/playbooks/refactoring.md
- Claude Code, plugin evals, the harness the evals run in. https://code.claude.com/docs/en/plugin-evals

## Research

- Simantika Bhattacharjee Dristi and Matthew B. Dwyer, "A Differential Fuzzing-Based Evaluation of Functional Equivalence in LLM-Generated Code Refactorings" (2026). https://arxiv.org/abs/2602.15761

## Reviews

- Maintainers' review comments on open-source TypeScript pull requests, 2026: remove the previous code in the same change rather than keep it beside the new; send facts through the owner's state rather than a callback between objects; say where code belongs; drop positional suffixes from names; name who owns a store subscription.

## Tools

The scripts install these at the versions in `scripts/typescript/package-lock.json` and run them unmodified; the repository redistributes none of their code.

- ESLint (MIT), the `complexity`, `max-depth`, `max-params`, `max-statements`, and `max-lines-per-function` rules. https://eslint.org/docs/latest/rules/complexity
- eslint-plugin-sonarjs (LGPL-3.0), `cognitive-complexity`. https://www.npmjs.com/package/eslint-plugin-sonarjs
- typescript-eslint (MIT), the parser. https://typescript-eslint.io/
- TypeScript (Apache-2.0), the compiler API behind `references.mjs`. https://www.typescriptlang.org/
- dependency-cruiser (MIT). https://github.com/sverweij/dependency-cruiser
- jscpd (MIT). https://github.com/kucherenko/jscpd
- knip (ISC). https://knip.dev/
- Vitest's reporters, for the test report formats. https://vitest.dev/guide/reporters
