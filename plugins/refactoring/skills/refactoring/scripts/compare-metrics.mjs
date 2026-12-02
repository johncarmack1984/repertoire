#!/usr/bin/env node
// The before/after delta table for two metrics files written by a language layer's measure script.
import { EXIT, cli, readJson, usage, writeJson, writeText } from './lib.mjs'

const HELP = `usage: compare-metrics.mjs <before.json> <after.json> [--rename OLD=NEW]... [--md FILE] [--json FILE] [--fail-on-rise]

Reads two metrics files (schema refactoring/metrics@1) and prints the delta table as markdown: for each kind
of entity (function, file, module), the sum and the maximum of each measure before and after; every
entity whose measures changed, appeared, or went away; the items new to each list (cycles, unused exports,
duplicated blocks); and every measure that rose. No composite score: each number stands on its own.
Exits 0 after printing, 1 when either file holds no entities (or, with --fail-on-rise, when anything rose),
2 on bad input.

  --rename OLD=NEW  pair an entity that moved or was renamed, by ID, e.g.
                    --rename 'src/order.ts#Order.discount=src/pricing.ts#memberDiscount'
  --md FILE         also write the markdown to FILE
  --json FILE       write the delta as JSON
  --fail-on-rise    exit 1 when any measure rose`

const fmt = n => (Number.isInteger(n) ? String(n) : n.toFixed(2))
const delta = (a, b) => {
  const d = b - a
  return d === 0 ? '0' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))}`
}

function load (path) {
  const m = readJson(path)
  if (m.schema !== 'refactoring/metrics@1' || !Array.isArray(m.entities)) {
    process.stderr.write(`${path}: not a refactoring/metrics@1 file\n`)
    process.exit(EXIT.usage)
  }
  return m
}

function byKind (entities, renames = new Map()) {
  const out = new Map()
  for (const e of entities) {
    const id = renames.get(e.id) ?? e.id
    if (!out.has(e.kind)) out.set(e.kind, new Map())
    out.get(e.kind).set(id, { ...e, id })
  }
  return out
}

function aggregate (map) {
  const totals = {}
  for (const e of map?.values() ?? []) {
    for (const [k, v] of Object.entries(e.measures ?? {})) {
      if (typeof v !== 'number') continue
      totals[k] ??= { sum: 0, max: -Infinity }
      totals[k].sum += v
      totals[k].max = Math.max(totals[k].max, v)
    }
  }
  return totals
}

function main () {
  const { values, positionals } = cli(HELP, {
    rename: { type: 'string', multiple: true },
    md: { type: 'string' },
    json: { type: 'string' },
    'fail-on-rise': { type: 'boolean' }
  })
  if (positionals.length !== 2) usage(HELP, 'give exactly two metrics files: <before.json> <after.json>')
  const renames = new Map()
  for (const r of values.rename ?? []) {
    const i = r.indexOf('=')
    if (i < 1) usage(HELP, `--rename takes OLD=NEW, got ${r}`)
    renames.set(r.slice(0, i), r.slice(i + 1))
  }
  const before = load(positionals[0])
  const after = load(positionals[1])
  if (before.entities.length === 0 || after.entities.length === 0) {
    process.stdout.write(`FAIL metrics: nothing to compare (${before.entities.length} entities before, ${after.entities.length} after)\n`)
    process.exit(EXIT.failed)
  }

  const kb = byKind(before.entities, renames)
  const ka = byKind(after.entities)
  const kinds = [...new Set([...kb.keys(), ...ka.keys()])].sort()
  const out = []
  const rose = []
  const json = { before: { ref: before.ref, commit: before.commit }, after: { ref: after.ref, commit: after.commit }, totals: [], entities: [], lists: {}, rose }

  out.push(`## Measured: ${before.ref ?? 'before'} → ${after.ref ?? 'after'}`, '')
  if (before.errors?.length || after.errors?.length) {
    out.push('Not measured, so absent from the tables below:', '')
    for (const e of [...(before.errors ?? []).map(e => `before: ${e}`), ...(after.errors ?? []).map(e => `after: ${e}`)]) out.push(`- ${e}`)
    out.push('')
  }
  out.push('| Kind | Measure | Sum before | Sum after | Δ | Max before | Max after | Δ |', '|---|---|--:|--:|--:|--:|--:|--:|')
  for (const kind of kinds) {
    const ta = aggregate(kb.get(kind))
    const tb = aggregate(ka.get(kind))
    for (const m of [...new Set([...Object.keys(ta), ...Object.keys(tb)])].sort()) {
      const a = ta[m] ?? { sum: 0, max: 0 }
      const b = tb[m] ?? { sum: 0, max: 0 }
      out.push(`| ${kind} | ${m} | ${fmt(a.sum)} | ${fmt(b.sum)} | ${delta(a.sum, b.sum)} | ${fmt(a.max)} | ${fmt(b.max)} | ${delta(a.max, b.max)} |`)
      json.totals.push({ kind, measure: m, before: a, after: b })
      if (b.sum > a.sum) rose.push(`${kind} ${m}, summed: ${fmt(a.sum)} → ${fmt(b.sum)}`)
      if (b.max > a.max) rose.push(`${kind} ${m}, worst ${kind}: ${fmt(a.max)} → ${fmt(b.max)}`)
    }
    out.push(`| ${kind} | count | ${kb.get(kind)?.size ?? 0} | ${ka.get(kind)?.size ?? 0} | ${delta(kb.get(kind)?.size ?? 0, ka.get(kind)?.size ?? 0)} | | | |`)
  }

  const rows = []
  for (const kind of kinds) {
    const mb = kb.get(kind) ?? new Map()
    const ma = ka.get(kind) ?? new Map()
    for (const id of [...new Set([...mb.keys(), ...ma.keys()])].sort()) {
      const b = mb.get(id)
      const a = ma.get(id)
      const names = [...new Set([...Object.keys(b?.measures ?? {}), ...Object.keys(a?.measures ?? {})])].sort()
      const changes = names
        .map(n => ({ n, x: b?.measures?.[n], y: a?.measures?.[n] }))
        .filter(({ x, y }) => x !== y)
      if (!b) rows.push(`| ${kind} | \`${id}\` | added | ${names.map(n => `${n} ${fmt(a.measures[n])}`).join(', ')} |`)
      else if (!a) rows.push(`| ${kind} | \`${id}\` | removed | ${names.map(n => `${n} ${fmt(b.measures[n])}`).join(', ')} |`)
      else if (changes.length) {
        rows.push(`| ${kind} | \`${id}\` | changed | ${changes.map(({ n, x, y }) => `${n} ${fmt(x ?? 0)} → ${fmt(y ?? 0)}`).join(', ')} |`)
        for (const { n, x, y } of changes) if ((y ?? 0) > (x ?? 0)) rose.push(`${kind} \`${id}\` ${n}: ${fmt(x ?? 0)} → ${fmt(y ?? 0)}`)
      }
      if (!b || !a || changes.length) json.entities.push({ kind, id, before: b?.measures ?? null, after: a?.measures ?? null })
    }
  }
  out.push('', '### Entities that changed', '')
  if (rows.length) out.push('| Kind | Entity | | Measures |', '|---|---|---|---|', ...rows)
  else out.push('None.')

  const listNames = [...new Set([...Object.keys(before.lists ?? {}), ...Object.keys(after.lists ?? {})])].sort()
  const listLines = []
  for (const name of listNames) {
    const lb = new Set(before.lists?.[name] ?? [])
    const la = new Set(after.lists?.[name] ?? [])
    const added = [...la].filter(x => !lb.has(x))
    const gone = [...lb].filter(x => !la.has(x))
    json.lists[name] = { before: lb.size, after: la.size, added, removed: gone }
    listLines.push(`- ${name}: ${lb.size} → ${la.size}${added.length ? `; new: ${added.map(x => `\`${x}\``).join(', ')}` : ''}${gone.length ? `; gone: ${gone.map(x => `\`${x}\``).join(', ')}` : ''}`)
    for (const x of added) rose.push(`new in ${name}: \`${x}\``)
  }
  if (listLines.length) out.push('', '### Lists', '', ...listLines)

  out.push('', '### Rose', '')
  if (rose.length) out.push('Name each in the PR body with its reason, or revert the step that raised it.', '', ...rose.map(r => `- ${r}`))
  else out.push('Nothing rose.')
  const md = `${out.join('\n')}\n`
  process.stdout.write(md)
  if (values.md) writeText(values.md, md)
  if (values.json) writeJson(values.json, json)
  process.exit(values['fail-on-rise'] && rose.length ? EXIT.failed : EXIT.ok)
}

main()
