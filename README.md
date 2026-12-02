# repertoire

Skills for coding agents, published as Claude Code plugins. Each is also a plain skill directory with a `SKILL.md`, scripts, and references, so any runner that follows the open agent skill standard can load it.

| Plugin | What it does |
|---|---|
| [`sidework`](plugins/sidework/) | Runs a task on its own branch in a git worktree beside your checkout. Leaves your checkout untouched. |
| [`build-review-lens`](plugins/build-review-lens/) | Reads a repository's PR history to find who reviews and what passes, then writes a lens skill for each reviewer to review your branch as that maintainer would. |
| [`refactoring`](plugins/refactoring/) | Refactors without changing behavior and proves it: tests pinned by ID, moves by binding, a measured delta, outputs compared byte for byte, and a verdict a script computes. |
| [`data-story`](plugins/data-story/) | Turns numbers into a point a reader gets in seconds and can act on, by answering the questions *Storytelling with Data* asks before anything is drawn. |
| [`data-dashboard`](plugins/data-dashboard/) | Builds, fixes, and reviews dashboards the way Stephen Few's *Information Dashboard Design* teaches: one screen read at a glance, every measure against its comparison, and color only for what needs attention. |
| [`data-map`](plugins/data-map/) | Designs, builds, and checks thematic maps the way the cartography canon teaches: the idiom chosen from the data and the reader's task, an equal-area projection where area matters, classes and color computed by code, flows that curve and point, and a render a cold reader checks. |
| [`write-with-style`](plugins/write-with-style/) | Writes and edits prose by Strunk's *The Elements of Style* (1918): the point first, a topic sentence to open each paragraph, definite sentences in the active voice, and no needless words. |

## Install

As Claude Code plugins:

```
/plugin marketplace add johncarmack1984/repertoire
/plugin install sidework@repertoire
/plugin install build-review-lens@repertoire
/plugin install refactoring@repertoire
/plugin install data-story@repertoire
/plugin install data-dashboard@repertoire
/plugin install data-map@repertoire
/plugin install write-with-style@repertoire
```

For any agent that reads skills, with the skills CLI:

```
npx skills add johncarmack1984/repertoire
```

Or as personal skills, from a clone:

```sh
git clone https://github.com/johncarmack1984/repertoire
ln -s "$PWD/repertoire/plugins/sidework/skills/sidework" ~/.claude/skills/sidework
ln -s "$PWD/repertoire/plugins/build-review-lens/skills/build-review-lens" ~/.claude/skills/build-review-lens
ln -s "$PWD/repertoire/plugins/refactoring/skills/refactoring" ~/.claude/skills/refactoring
ln -s "$PWD/repertoire/plugins/data-story/skills/data-story" ~/.claude/skills/data-story
ln -s "$PWD/repertoire/plugins/data-dashboard/skills/data-dashboard" ~/.claude/skills/data-dashboard
ln -s "$PWD/repertoire/plugins/data-map/skills/data-map" ~/.claude/skills/data-map
ln -s "$PWD/repertoire/plugins/write-with-style/skills/write-with-style" ~/.claude/skills/write-with-style
```

## sidework

Claude Code's own worktrees go in `.claude/worktrees/`, inside the repository, where Cargo, just and Node all see the checkout's config on top of the branch's. sidework puts each task's worktree beside the checkout instead. The table of what breaks nested, and the lab script that reproduces it, are in [its README](plugins/sidework/README.md).

## Review lenses

A review lens turns evidence of a maintainer's reviews into a review you can run before theirs. `build-review-lens` reads a repo's PR history, giving more weight to the last six months, to find who actually reviews and what passes. It writes a `<name>-lens` skill that reviews your branch as that maintainer will, leaving them nothing to flag when the PR opens.

The evidence comes from review habits. CONTRIBUTING.md describes the project maintainers want; merged PRs and their comments show the project they run. Once one repo's lens was tuned, PRs started merging on sight. A neighboring repo with a different maintainer kept sending the same comments back.

The mining script ranks reviewers by activity, weighted toward recent reviews. It shows who merges and how long outside contributors wait by PR size, then collects every word from each top reviewer, grouped by PR. A few merged PRs are held back to test the finished lens against comments it hasn't seen. The lens is one file: steps, rules backed by verbatim evidence and PR numbers, and pitfalls the repo's CI never spells out. The lens template, the evidence template and the refinement loop are in [`reference/`](plugins/build-review-lens/skills/build-review-lens/reference/).

## refactoring

Refactoring changes how code is built, never what it does. `refactoring` loads when an agent is asked to refactor, extract, move, rename, split, or clean up code, and holds it to that contract with evidence. It classifies the request first and leaves out any fix or feature riding along. It pins current behavior with tests named by ID, moves code by binding rather than by text, and measures complexity, coupling, duplication, and unused exports before and after. Then it compares outputs byte for byte and lets a script give the verdict: PROVEN, PARTLY PROVEN, or NOT PROVEN. The work ends in pull requests small enough for a strict maintainer, gated by the reviewer lenses `build-review-lens` writes.

The doctrine is fourteen rules in the skill's own words, drawn from Fowler, Beck, Feathers, Ousterhout, and Metz and from maintainers' reviews, each with a right and a wrong TypeScript example. The method holds in any language. The reference and measuring scripts cover TypeScript and JavaScript; they install their pinned tools once, outside the repository, and write nothing into it. The skill's [`reference/sources.md`](plugins/refactoring/skills/refactoring/reference/sources.md) maps each part to its source.

### With the skill and without it

Each eval case runs one prompt with the skill and without it. A scorer in [`evals/score/`](plugins/refactoring/evals/score/) then checks both arms' sandboxes by script: the same test IDs all passing, protected files unchanged, a clean typecheck, the case's output log byte for byte, no export without a consumer, and no new module with one consumer. This table is published with each release.

| Case | Trap | Runs per arm | Pass rate with (SD) | Pass rate without (SD) | Both pass, with only, without only, both fail | Cost per run, with and without | Time per run, with and without |
|---|---|--:|--:|--:|---|--:|--:|
| `pure-rules` | rules that read `this` move into pure functions; an energy total that only the output log shows exactly | pending | pending | pending | pending | pending | pending |

Pending the full run: ten cases, five runs per arm on Opus 5.5 and three on Sonnet 5. This version ships the first case and the scorer.

## data-story

A reader gives a page of numbers a few seconds before deciding whether to keep reading. `data-story` loads when an agent is about to put numbers in front of someone: a chart, a table, a slide, or results going into a PR description, a README, or a report. Before anything is drawn, the agent answers the questions Cole Nussbaumer Knaflic's *Storytelling with Data* asks: who is the one reader, what should they do when they finish, and what is the point in one sentence.

<img src="plugins/data-story/skills/data-story/assets/storage-cost.svg" alt="Line graph of monthly cloud spend by service. Storage cost doubles after debug logging is turned on in June, while compute and network stay flat. The title asks for a 14-day retention on debug logs." width="720">

Then it builds one lesson of the book at a time, with each step reading its chapter's file when the step starts. A chooser picks the visual from the dozen the book uses, by what the reader needs to see: a sentence for one or two numbers, a table for values to look up, a line for change over time, bars from zero for categories, and no pies. Only the chosen visual's file loads, and the main file is half its old length. What doesn't help the reader is cut, the accent color goes to the data the title talks about and to nothing else, and the title says the conclusion or the ask. The chart above is one of two the skill includes as models.

When the visual is ready, every line the reader will read goes to `write-with-style` with a list of what the edit has to keep: every number, every caveat, and the number that cuts against the point. `write-with-style` installs with `data-story` as a dependency. Before the piece goes out, the agent recomputes every number the words claim and gives it to a reader who has no context.

Eight of its evals are the book's own examples: the pilot science program's budget request, the ticket backlog behind a hiring request, ten design concerns of which three are noise, five products' prices leading to a recommendation, a tax-rate chart whose axis starts at 34%, and chapter 2's examples of a slopegraph, a waterfall, and a scatterplot. Three more are benchmark numbers for a PR: raw runs that belong in one table, one before and after that stays a sentence, and a run set with two slow outliers where a mean would mislead. Each case also checks that the run read no visual it didn't choose.

The table rules still follow Stephen Few's *Show Me the Numbers* and the measurement rules Martin Kleppmann's *Designing Data-Intensive Applications*, each loaded only when the piece needs it. The skill's [`reference/sources.md`](plugins/data-story/skills/data-story/reference/sources.md) maps each file to its chapter.

## data-dashboard

A dashboard is read at a glance or not at all. `data-dashboard` loads when an agent is asked for a dashboard, a KPI or metrics page, a scorecard, or a monitoring screen, or to fix or review one. It designs by Stephen Few's *Information Dashboard Design* (2006): one screen with nothing to scroll, every measure against its target, prior period, or normal range, bullet graphs and sparklines where most dashboards put gauges and bare numbers, and color kept for the few things that need action.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="plugins/data-dashboard/skills/data-dashboard/assets/example/blood-supply-dark.png">
  <img src="plugins/data-dashboard/skills/data-dashboard/assets/example/blood-supply.png" alt="A blood center's morning dashboard on one screen, nearly all in gray. Days of supply for eight blood types fill the top left, and the only red marks a 1.6-day supply of O-negative and the hospitals and donor bookings that are short of it." width="720">
</picture>

The agent draws nothing by hand. The skill ships a small library that draws Few's display media as SVG, so every bullet graph and sparkline follows the geometry measured from his figures, and the page needs no network. For more items than a table can hold, it draws a treemap that colors each one by the same alert rule. The page follows the reader's light or dark setting, and the dark palette meets the same contrast targets as the light one. A check script renders the page in headless Chrome in both schemes and fails it when it scrolls, clips or overlaps text, draws a pie, or shows a number with nothing to compare it to, naming Few's mistake each time. The agent then looks at the screenshots before it reports.

Asked to fix a dashboard, the skill keeps every measure and rewrites the presentation, in place for Recharts, Chart.js, ECharts, Vega-Lite, or Grafana, or as a new page. Asked to review one, it cites Few's thirteen mistakes by number, gives each fix in a line, and marks nothing that keeps the rules.

Four of its evals are the situations in the book's chapter 8: the sales manager's dashboard, the CIO's, the web marketing analyst's, and a sales dashboard full of chapter 3's mistakes to fix. A fifth reviews a Grafana dashboard, and a sixth checks that a single chart for a README goes elsewhere. The skill's [`reference/sources.md`](plugins/data-dashboard/skills/data-dashboard/reference/sources.md) maps each step to its chapter and lists where the skill departs from the 2006 book.

## data-map

A thematic map makes an argument about where, and most of the ways to get one wrong look fine. `data-map` loads when an agent is asked to map data or show it by place, region, or route, or to fix or review a map. It works through the decisions in Terry Slocum and colleagues' *Thematic Cartography and Geovisualization*, Tamara Munzner's *Visualization Analysis and Design*, and Ian Muehlenhaus's *Prompt Cartography*, with Jenny and colleagues' flow-map principles, Yang and colleagues' study of flows on globes, and Schöttler and colleagues' design space for geospatial networks.

<img src="plugins/data-map/skills/data-map/assets/example/movers/movers.png" alt="The lower 48 states in an Albers projection, with the 50 largest moves between states in 2024 drawn as curved orange-brown arrows, the widest and darkest from California to Texas. The title says that of the 50 biggest moves, 40 went next door or to Florida or Texas, and a table beside the map lists the ten largest with their margins of error." width="720">

Before it draws, the agent writes a brief: who reads the map, the one question it answers, what the data can and can't support, and up to three candidate idioms with the way each would mislead. A small CLI then does the arithmetic that looks right when it's wrong. It refuses raw counts on a choropleth, picks the classes from the distribution, sizes symbols by area, curves each flow around the places it doesn't connect, splits lines at the antimeridian, and writes one legend file that both the map and its legend read. Templates for MapLibre GL JS, with equal-area projections through a registered CRS, for deck.gl, and for a native MapLibre app start with nothing the brief didn't ask for.

A check renders the page in headless Chrome and fails a Mercator world choropleth, Web Mercator tiles under a custom projection, a legend color missing from the render, and motion that starts by itself. Then a critic with no context answers three questions about the screenshot, and its answers are graded against ones the code computed, which counters a model's habit of praising its own work.

Asked to fix a map, the skill keeps every value and changes the encoding in the map's own stack. Asked to review one, it cites 36 numbered pitfalls and gives each fix in a line.

Its eight evals ask for a world map of rates from raw counts, an interactive map of trips between bike-share stations, a globe of student flows across the Pacific, a symbol map of hospital beds, a review of a Mercator map full of defaults, a refine of straight flows, and two requests where a chart beats a map. The skill's [`reference/sources.md`](plugins/data-map/skills/data-map/reference/sources.md) maps each step to its sources and records where they disagree.

## write-with-style

An agent writes prose that people have to read: PR descriptions, commit messages, READMEs, issues, review comments, and email. `write-with-style` loads before it writes any of that, and when it's asked to tighten, edit, or review a draft. It edits by the rules of William Strunk Jr.'s *The Elements of Style* (1918). The point comes first, in one sentence. Each paragraph opens on its topic sentence and ends on its consequence. Each sentence makes a definite assertion in the active voice and ends on its news. Every word tells.

The rules are the book's, cited by its own numbers, with Strunk's examples quoted, since the 1918 text is in the public domain. Where usage has changed since 1918, the skill says so and follows today's: *they* for a person of unknown gender, a comma before *so*, and *today* without its hyphen. Because editors reflow text and spell checkers catch typos, line-end hyphenation is out, and the spelling list shrinks to the pairs a checker misses. The skill's [`reference/sources.md`](plugins/write-with-style/skills/write-with-style/reference/sources.md) maps each rule to its chapter, lists every departure with its reason, and marks which lines are the skill's reading rather than Strunk's.

A revision keeps every fact, figure, name, link, and code span, and cuts a prediction nobody has measured. A review quotes each fault, cites its rule, and gives the fix, the way Strunk meant his numbers to be used "in correcting manuscript." A sentence that keeps the rules gets no mark. The skill's evals grade three jobs: tightening an agent-written PR description without losing a fact, writing a README section from rough notes, and reviewing a docs page with five planted faults and two sentences that only a 1918 reading would mark.

## Development

`just validate` checks the marketplace and every plugin with `claude plugin validate --strict`. `just lint` runs shellcheck over the plugins' shell scripts and eval scaffolds, and compiles their Python and Node scripts. `just refactoring` runs refactoring' self-tests: its comparison and verdict scripts, its TypeScript layer on a planted project, and its eval scorer on planted sandboxes. `just eval sidework`, `just eval refactoring`, `just eval data-story`, `just eval data-dashboard`, `just eval data-map`, and `just eval write-with-style` run those plugins' eval suites, `just dashboards` runs data-dashboard's library tests and palette check, then checks its template, components page, and worked example in headless Chrome, `just maps` runs data-map's tests and checks its fixture pages in headless Chrome, `just maps-native` builds data-map's native template and checks its snapshot, and `just lab` reproduces the nested-worktree failures. Each plugin's icon is an SVG in `icons/`, and `just icons` renders it to the plugin's `.claude-plugin/icon.png`. CI runs the same checks on every push and pull request, and builds the native template on macOS when its files change; the evals workflow runs on demand and needs an `ANTHROPIC_API_KEY` secret.
