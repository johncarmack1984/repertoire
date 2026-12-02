# Catalog in TypeScript

The TypeScript steps for each refactoring in `../catalog.md`. "References" means the list from the LSP tool or `references.mjs` (`typescript.md`). After every entry: the repository's typecheck, then the pinned tests by ID.

## Extract Function

- Give the new function explicit parameter and return types; do not let an inferred `any` or a widened literal type in.
- A fragment that assigns to an outer `let` returns the new value instead, and the caller assigns it.
- A fragment that reads `this` takes the fields it reads as parameters (rule 6), unless it stays a private method.
- An `await` inside the fragment makes the new function `async` and every call an `await`; check that the order of effects holds.

## Inline Function

- Copy the body with each caller's own arguments substituted; keep each caller's types.
- Delete the function and its export in the same change, then run `references.mjs --exports` on its old module to confirm nothing else imported it.

## Move Function

- Move it beside the type it works on; if that file declares the type, the function goes in that file, exported.
- Update every import from the references list, keeping `import type` for type-only uses.
- Update barrel files (`index.ts`) that re-exported it from the old path; remove the old export, leaving no forwarding re-export for internal code.
- Run `measure.mjs` to confirm no new cycle, and compare the emitted declarations when the function was public.

## Change Function Declaration

- Rename by binding: edit exactly the references list, leave the "same text" list alone.
- For a new parameter, update every caller in the same change; do not add an optional parameter with a default just to spare callers.
- Turning several parameters into one object is Introduce Parameter Object, below.
- An overloaded function changes every overload signature together.

## Replace Query with Parameter

- The caller reads the value (`this.target`, a store read, a module constant) and passes it; the function's parameter gets the narrowest type that fits.
- Pass a `readonly` view or the plain value, not the owner itself.

## Replace Parameter with Query

- Only when every caller derives the argument the same way from something the function already receives.

## Separate Query from Modifier

- The query returns a value and takes everything it reads as parameters; the modifier stays a method on the owner, and it is the only code that assigns the owner's fields.
- A method that returned a value and set a field becomes: `const next = decide(state)`, then `this.apply(next)`.

## Split Phase

- Define the intermediate data as an `interface` or `type` with `readonly` fields, so the second phase cannot write back into the first.
- Each phase is a function; the second phase's input type is the first phase's return type.

## Combine Functions into Transform

- Return a new object (`{ ...input, derived }`) rather than mutating the input; give the result its own type.

## Encapsulate Variable

- Make the field `private` (or `#private`) and `readonly` where only the constructor writes it; expose reads through a getter or a method, and writes through methods named for what they do.
- Exported module-level `let` variables become functions; a consumer that imported the `let` saw live updates, so check whether a consumer relied on that.

## Slide Statements

- Watch for getters, `await`, and calls that throw: each is a statement with effects even when it looks like a read.

## Remove Dead Code

- `references.mjs --symbol` returns only the definition, or `--exports` marks the export with no consumer, and `measure.mjs`'s unusedExports or unusedFiles lists it.
- Check strings that could reach it at run time (a registry keyed by name, a plugin loader, a published entry point in `package.json`'s `exports` or `main`) before deleting.

## Introduce Parameter Object

- Declare an `interface` with `readonly` fields, named for what the group is (`Setpoint`, not `SetpointParams` or `Options`).
- Update every caller to build the object; reuse an existing type when one already carries those fields.
