# Catalog

The refactorings this work uses most, from Martin Fowler's catalog, each in the form a plan step names it. For each: what it does, the check that makes it safe before the edit, and what to verify after. `typescript/catalog.md` has the TypeScript steps. Every entry ends the same way: typecheck, then the pinned tests by ID.

## Extract Function

- **Does:** turns a fragment into a function named for what it does, called from where the fragment was.
- **Safe when:** every variable the fragment reads is passed in or stays in scope, and every variable it writes that is read later comes back as a return value.
- **Check after:** evaluation order is unchanged (a side effect moved into an argument list runs at a different time); the new function has one job its name states.

## Inline Function

- **Does:** replaces calls to a function with its body and deletes the function; the way out of a wrong abstraction.
- **Safe when:** the reference list shows every caller, the function is not part of a published interface, and no caller relies on it being one place (a mock, a spy, a dynamic lookup by name).
- **Check after:** each caller's copy keeps that caller's own inputs.

## Move Function

- **Does:** moves a function to the module that owns the types or data it works on.
- **Safe when:** the reference list shows every caller and every re-export, and the target module does not import the source module (or a cycle appears).
- **Check after:** imports point at the new home; the old module keeps no forwarding copy; no new cycle; the published interface is unchanged unless the move was the point.

## Change Function Declaration

- **Does:** renames a function or changes its parameters, and updates every caller in the same change.
- **Safe when:** the reference list is complete, including calls through re-exports, callbacks, and objects that hold the function.
- **Check after:** no caller passes arguments in the old order; text with the same name that is not this binding is untouched.

## Replace Query with Parameter

- **Does:** makes a function take a value as a parameter instead of reading it from its owner, a global, or a store.
- **Safe when:** the value is the same at every call site at the moment of the call, so the caller can read it once and pass it.
- **Check after:** the function no longer reaches into its former owner; callers that read the value later than the function did still get the same value.

## Replace Parameter with Query

- **Does:** the reverse: drops a parameter the function can work out itself from what it already has.
- **Safe when:** every caller passes the same derivation, so nothing a caller chose is lost.
- **Check after:** the function still depends only on what its owner exposes, not on hidden state.

## Separate Query from Modifier

- **Does:** splits a function that both returns a value and changes state into one that returns and one that changes.
- **Safe when:** each caller that used the return value calls the query, and each caller that relied on the change calls the modifier, in the original order.
- **Check after:** the query has no side effects; the modifier runs exactly as often as before.

## Split Phase

- **Does:** splits code that does two things in sequence into two phases joined by a plain data structure, such as parse then compute, or decide then apply.
- **Safe when:** the second phase needs only what the first phase hands it.
- **Check after:** the intermediate structure is plain data; the first phase changes no state the second reads.

## Combine Functions into Transform

- **Does:** gathers functions that each derive values from the same input into one function that returns the input enriched with them.
- **Safe when:** no caller changes the input between the derivations.
- **Check after:** the input is not mutated; the derived values are computed once.

## Encapsulate Variable

- **Does:** puts a widely written variable or field behind functions, so its owner controls every write.
- **Safe when:** the reference list shows every read and write, including writes through aliases.
- **Check after:** only the owner writes it; readers that held a reference still see updates when they did before.

## Slide Statements

- **Does:** moves statements next to the code they belong with, usually to prepare an extraction.
- **Safe when:** no statement between the old and new position reads or writes what the moved statement writes, and the moved statement reads nothing they write.
- **Check after:** exceptions and early returns still happen at the same point for every input.

## Remove Dead Code

- **Does:** deletes code nothing reaches.
- **Safe when:** the reference list is empty outside the code itself, and nothing reaches it by name at run time (reflection, string lookups, configuration, a published entry point).
- **Check after:** the unused-exports and unused-files lists shrink; nothing else changes.

## Introduce Parameter Object

- **Does:** replaces a group of parameters that travel together with one object of a named type.
- **Safe when:** the parameters are always passed together and mean one thing together.
- **Check after:** the object is read-only, or its single writer is clear; callers do not build it differently than they passed the values.
