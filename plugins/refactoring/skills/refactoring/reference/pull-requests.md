# Pull requests

A refactor is done when a strict maintainer merges it. This file covers the plan, the slices, the rounds of review, the body, and the reviewer lenses that gate each of them.

## The plan, before code

When the direction of the code is a maintainer's call (a module they own, a pattern they set, anything large), the plan goes to them before code, as an issue or a comment. Its shape:

```text
Context: one line on what is hard today and what this makes easy.

1. Move the member discount rule from Cart into pricing.ts, beside Line, the type it reads. Evidence: the 14 cart tests by ID; the output log.
2. ...

Question: one pull request, or one per step?
```

Each step is one named refactoring, says where the code goes and why it belongs there, and names its evidence. Saying where and why answers the question reviewers ask most of moved code: is this the right place for it?

## Follow the latest direction

Before planning, read the area's recent merged refactors and their review threads. A plan that brings back a dependency they removed, or a pattern they replaced, gets refused however clean it is.

## Slices

- One change per pull request, in its smallest shape. Characterization tests land first, on their own; a refactor that prepares a fix lands before the fix.
- Replace rather than add and remove later: each slice migrates its callers and deletes the old path.
- The maintainer chooses one pull request or one per step. Offer both; do not decide for them.
- Facts flow through the owner's state, not through callbacks handed between objects. Each subscription or listener states who owns it: the owner it dies with, or the one that removes it on teardown.
- Check every new name against doctrine rule 9 before every push.

## Rounds of review

- Answer each round with one push, after the lenses have run on it. No trickle of small pushes, and no force push while the pull request is under review.
- Within a round, fix the production code first and the tests after, so a test change never hides a code change.
- Reply to each comment with what changed and where, or with the question it raises.

## The body

- Under 300 words before any checklist the repository's template asks for.
- The motivation and the kind of change first, so the reader knows to review it as a refactor.
- What moved and where, as a short list.
- The measurements as tables: the delta table (`measurements.md`) and any bench comparison the repository runs.
- The identity result in one line naming what it covered, such as "Identity: PROVEN over 14 tests and 6 scenarios; not covered: rendering on GPUs".
- Deferred items as links to issues, not a "not in this PR" section.
- Every claim reproducible from the branch tip.
- Disclosure of how the work was made follows the repository's policy, worded by the person submitting it. This skill adds none of its own.

## The lens gate

A reviewer lens is a skill that reviews the way one maintainer does, written from their review history (`build-review-lens` in the same marketplace builds one). The lenses are the gate before anything goes out.

- **Discovery.** Look for skills named `*-lens` whose description names the target repository, and for the repository's written review rules: CONTRIBUTING, AGENTS.md, CLAUDE.md.
- **Three gates.** On the plan before any code; on each slice before its pull request opens; on each round before each push.
- **Rulings.** A lens returns rulings of two kinds. An *apply* ruling is made, then the repository's gates, the measurements, and the identity verdict run again. A *submitter* ruling is a call for the human who submits the work; stop and hand it to them.
- **Pass condition.** Every lens reports every rule it checked, no apply ruling is open, the identity verdict is PROVEN, and the delta table is attached.
- **Order.** The lens of the maintainer who decides first, then the lens that owns the body or the area's conventions.
- **Freshness.** A lens lags its reviewer. Before each round, read the reviewer's comments newer than the lens's latest evidence, on the open pull request and on the area. Apply a ruling the lens lacks, and report it so the lens can be refined.
- **No lens.** Recommend building one before the first pull request; meanwhile, read the review comments on the area's last 20 merged pull requests and apply what they teach.
- **A second opinion.** Optionally, independent review agents such as Anthropic's `pr-review-toolkit`, run after the lenses.
