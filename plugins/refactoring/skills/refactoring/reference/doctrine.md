# Doctrine

These are the rules an agent breaks by default when it refactors. Each gives the rule, the reason, and where it comes from; `sources.md` has the links, and `typescript/doctrine.md` has a right and a wrong example for each. The rules hold in any language.

## 1. One kind of change at a time

A refactor changes structure and nothing else. No behavior change, bug fix, or feature rides along; a bug found on the way is written up and left alone.

Why: a diff that mixes the two cannot be checked. Green tests prove nothing when some behavior was meant to change, and a reviewer cannot tell which lines carry the risk.

From: Fowler's account of Kent Beck's two hats ("You can only wear one hat at a time"); Beck's rule for agents, "Never mix structural and behavioral changes in the same commit"; the request gate of the .NET team's `csharp-refactoring` skill.

## 2. Pin before moving

Before the first edit, name and count the tests that cover the code, by test ID. Where none do, write characterization tests that record what the code does now, as their own step. A type check and a lint pass are not a pin.

Why: a refactor is only as safe as the tests that would notice a change. Code without tests should be assumed broken, and a test written after the move records the new behavior, not the old.

From: Michael Feathers on characterization tests and seams; Fowler, Self Testing Code; the refactoring playbook in Lauren Tan's pstack.

## 3. Make the change easy, then make the easy change

When a fix or feature is hard to add, refactor first so it becomes easy, land that refactor on its own, then make the change.

Why: the refactor is checked as a refactor (nothing changed) and the change is checked as a change (one thing changed). Done together, neither check holds.

From: Kent Beck's line, as Fowler's preparatory-refactoring example tells it.

## 4. Replace, don't add beside

Move every caller to the new path and delete the old one in the same change. Internal code gets no compatibility shim, alias, or deprecated copy. Expand, migrate, and contract in separate releases only across a boundary other people depend on, such as a published package's API.

Why: an old path left "for now" doubles what a reader must hold and what tests must cover, and it rarely goes away. Replacing in one change also keeps the diff honest about its reach.

From: a maintainer's review asking to replace code rather than add it and remove the old later; pstack; the .NET skill's wrapper rows; Danilo Sato's Parallel Change, for the published case.

## 5. Code lives with its owner

Functions sit beside the types and data they work on, in a module that already exists, rather than in a new module with one consumer. The owner of a piece of state stays its only writer: moved code returns values, or actions the owner applies. A subscription or listener states who owns it, either the owner it dies with or the one that removes it on teardown.

Why: code split away from its owner makes every reader jump between files to answer one question, and a second writer of state makes every change to that state a search. A shallow module adds an interface without hiding anything.

From: John Ousterhout's shallow modules and pass-through methods; maintainers' reviews on where code belongs and who owns a subscription.

## 6. A pure function takes what it reads

A function pulled out of a class or a stateful module takes its inputs as values and returns values or actions. It reads no `this`, calls no callback into its former owner, and reads no global store.

Why: a pure function can be tested with plain values, reused without its owner, and read without knowing the owner's state. A callback handed between objects couples them as tightly as before while hiding the coupling.

From: Fowler's Replace Query with Parameter, Separate Query from Modifier, and Split Phase; a maintainer's review asking that facts flow through the owner's state rather than through a callback between objects.

## 7. No abstraction on the second copy

Two similar blocks stay separate until a third shows what they truly share. When they are merged, inputs that differ stay distinct parameters. A wrong abstraction is undone by inlining it back into its callers.

Why: "Duplication is far cheaper than the wrong abstraction." A helper that merges two inputs that only look alike breaks one caller the first time the other changes.

From: the rule of three, via Fowler; Sandi Metz, The Wrong Abstraction, quoted through Apollo's Rust handbook, section 1.8, which also says to unwind a wrong abstraction by inlining; the .NET skill's eval stimulus that collapses distinct inputs.

## 8. Deep modules, minimal surface

A new module or interface hides more than it exposes. Every export has a consumer outside its file. An internal refactor leaves the published interface (exported types, emitted declarations, public headers) unchanged, byte for byte.

Why: each export is a promise someone may rely on, and each shallow layer is one more place to look. The published interface is what other people's code compiles against.

From: Ousterhout's deep modules and information leakage; the byte-identical published interface is this skill's own rule.

## 9. Names say what the thing is or does

Name a function for what it returns or does, and a value for what it is. No positional or filler suffixes (`xxxAt`, `somethingOf`, `Helper`, `Utils`, `Data`, `Info`), no abbreviations, and a function that mutates says so.

Why: a reader meets the name long before the body. Filler suffixes are the marks reviewers now read as machine-written, and they draw a review comment each.

From: a maintainer's review of names with positional suffixes; typescript-eslint's `code-clarity` skill.

## 10. Fix types at their source

When the type checker objects, change the declaration or narrow the parameter so the type is true. Do not cast to the language's escape type, cast twice through an unknown type, add a guard that exists only to quiet the checker, or turn a lint rule off.

Why: a cast moves the error from compile time to run time, where a refactor cannot see it. An untrue type spreads to every caller.

From: typescript-eslint's `types-not-workarounds` skill.

## 11. Move by binding, not by text

Before a move or rename, list every reference to the binding with the compiler or language server. Edit those, leave the same text elsewhere alone, then compile.

Why: search and replace renames the wrong thing and misses the right one: another scope's variable with the same name, a string, a comment, a re-export under another name. Fowler points out that a model is a slow, costly way to do a rename a tool does exactly.

From: Fowler's fragment of 2026-02-13; the .NET skill; JetBrains' `refactoring-code` skill.

## 12. Measure, don't assert

"Simpler", "cleaner", and "decoupled" are claims. The delta table of complexity, coupling, duplication, and unused exports is the evidence; a measure that rises is named with its reason, and a diff that lowers nothing a reader carries is reverted.

Why: reviewers trust numbers they can reproduce and discount adjectives. One composite score invites gaming, so each measure stands alone.

From: pstack's reader-load test; the deterministic checks of the best language skills, which keep approval off a model's judgment; Kent Beck on coupling as the spread of a change.

## 13. Small named steps, each green

Work as a series of small steps, each one named refactoring, each followed by the typecheck and the pinned tests. A step that goes red is undone, not patched forward.

Why: refactoring is a sequence of small behavior-preserving transformations. A red step undone costs a minute; a red step patched forward hides which change broke what.

From: Fowler's definition of refactoring; the Mikado method's revert-on-red.

## 14. Tests go through the real consumer

A refactor adds no tests of implementation details and edits no test to make it pass. Characterization tests go through the code's real callers, so they survive the move they protect.

Why: a test pinned to the old structure fails on the new one and gets rewritten, and then it proves nothing. A test edited to pass hides exactly the change it was there to catch.

From: the .NET skill, which fails a refactor that edits a test to pass; Feathers on characterization tests.
