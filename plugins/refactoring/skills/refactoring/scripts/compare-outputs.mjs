#!/usr/bin/env node
// Exact comparator for output logs and emitted files: no tolerance, no rounding, first difference with both values.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { EXIT, cli, plural, usage, writeRecord } from './lib.mjs'

const HELP = `usage: compare-outputs.mjs <base> <branch> [--expect-different] [--label NAME] [--record FILE]

Compares two files byte for byte, or two directories file by file (same file names, same bytes).
Exits 0 when they are identical, 1 when they differ or there is nothing to compare, 2 on bad input.
On a difference it prints the first one: the file, the line and column, both lines, and both values.

  --expect-different  a canary run: exit 0 only when a difference is found
  --label NAME        the check this comparison stands for: outputs (default), control, canary, surface
  --record FILE       write the result as JSON for verdict.mjs`

const SEPARATORS = /[\s,;=:|()[\]{}<>"']/

function kindOf (path) {
  try {
    const s = statSync(path)
    return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other'
  } catch {
    return 'missing'
  }
}

function filesUnder (root) {
  const out = []
  const walk = dir => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) out.push(relative(root, path))
    }
  }
  walk(root)
  return out
}

function isText (buf) {
  return !buf.includes(0)
}

function lineCount (buf) {
  if (buf.length === 0) return 0
  const text = buf.toString('utf8')
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}

// The token around a column; at the end of a line, the token the line ends on, so "0.315" against
// "0.31500000000000006" shows both numbers.
function tokenAt (line, col) {
  let start = Math.min(col, line.length)
  let end = start
  while (start > 0 && !SEPARATORS.test(line[start - 1])) start--
  while (end < line.length && !SEPARATORS.test(line[end])) end++
  if (start < end) return line.slice(start, end)
  return col < line.length ? JSON.stringify(line[col]) : '(end of line)'
}

// The first difference between two buffers known to differ, described for a reader.
function firstDifference (a, b) {
  if (!isText(a) || !isText(b)) {
    let i = 0
    while (i < a.length && i < b.length && a[i] === b[i]) i++
    const hex = (buf) => (i < buf.length ? `0x${buf[i].toString(16).padStart(2, '0')}` : 'end of file')
    return { where: `byte ${i}`, base: hex(a), branch: hex(b) }
  }
  const lines = buf => {
    const text = buf.toString('utf8')
    return (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')
  }
  const la = lines(a)
  const lb = lines(b)
  let n = 0
  while (n < la.length && n < lb.length && la[n] === lb[n]) n++
  if (n >= la.length || n >= lb.length) {
    const longer = n < la.length ? 'base' : 'branch'
    const extra = n < la.length ? la[n] : lb[n]
    return { where: `line ${n + 1}`, line: n + 1, base: n < la.length ? la[n] : '(end of file)', branch: n < lb.length ? lb[n] : '(end of file)', note: `${longer} has more lines, starting with ${JSON.stringify(extra)}` }
  }
  const x = la[n]
  const y = lb[n]
  let c = 0
  while (c < x.length && c < y.length && x[c] === y[c]) c++
  return { where: `line ${n + 1}, column ${c + 1}`, line: n + 1, column: c + 1, baseLine: x, branchLine: y, base: tokenAt(x, c), branch: tokenAt(y, c) }
}

function compareFiles (base, branch) {
  const a = readFileSync(base)
  const b = readFileSync(branch)
  const items = Math.max(lineCount(a), lineCount(b), a.length > 0 || b.length > 0 ? 1 : 0)
  if (a.equals(b)) return { items, same: true, unit: 'line' }
  return { items, same: false, unit: 'line', first: firstDifference(a, b) }
}

function compareDirs (base, branch) {
  const fa = filesUnder(base)
  const fb = filesUnder(branch)
  const setB = new Set(fb)
  const setA = new Set(fa)
  const missing = fa.filter(f => !setB.has(f))
  const extra = fb.filter(f => !setA.has(f))
  const differing = []
  let first = null
  for (const f of fa.filter(p => setB.has(p))) {
    const r = compareFiles(join(base, f), join(branch, f))
    if (!r.same) {
      differing.push(f)
      if (!first) first = { file: f, ...r.first }
    }
  }
  const items = new Set([...fa, ...fb]).size
  const same = missing.length === 0 && extra.length === 0 && differing.length === 0
  return { items, same, unit: 'file', missing, extra, differing, first }
}

function describe (r) {
  const lines = []
  if (r.missing?.length) lines.push(`missing from branch: ${r.missing.slice(0, 10).join(', ')}${r.missing.length > 10 ? ', …' : ''}`)
  if (r.extra?.length) lines.push(`only in branch: ${r.extra.slice(0, 10).join(', ')}${r.extra.length > 10 ? ', …' : ''}`)
  if (r.differing?.length) lines.push(`differing files: ${plural(r.differing.length, 'file')}`)
  const f = r.first
  if (f) {
    lines.push(`first difference: ${f.file ? `${f.file}, ` : ''}${f.where}`)
    if (f.baseLine !== undefined) {
      lines.push(`  base:   ${f.baseLine}`)
      lines.push(`  branch: ${f.branchLine}`)
    }
    lines.push(`  value:  ${f.base}  (base)  ≠  ${f.branch}  (branch)`)
    if (f.note) lines.push(`  ${f.note}`)
  }
  return lines
}

function main () {
  const { values, positionals } = cli(HELP, {
    'expect-different': { type: 'boolean' },
    label: { type: 'string' },
    record: { type: 'string' }
  })
  if (positionals.length !== 2) usage(HELP, 'give exactly two paths: <base> <branch>')
  const [base, branch] = positionals
  const ka = kindOf(base)
  const kb = kindOf(branch)
  if (ka === 'missing' || kb === 'missing') usage(HELP, `not found: ${ka === 'missing' ? base : branch}`)
  if (ka !== kb || ka === 'other') usage(HELP, `compare a file with a file or a directory with a directory (${base} is a ${ka}, ${branch} is a ${kb})`)

  const canary = Boolean(values['expect-different'])
  const check = values.label ?? (canary ? 'canary' : 'outputs')
  const r = ka === 'dir' ? compareDirs(base, branch) : compareFiles(base, branch)

  let ok
  let summary
  if (r.items === 0) {
    ok = false
    summary = `nothing to compare: ${ka === 'dir' ? 'both directories hold no files' : 'both files are empty'}`
  } else if (canary) {
    ok = !r.same
    summary = r.same ? `canary missed: the changed run's output is identical over ${plural(r.items, r.unit)}` : `canary caught: ${r.first ? r.first.where : 'the outputs differ'}`
  } else {
    ok = r.same
    summary = r.same ? `identical: ${plural(r.items, r.unit)}` : `different: ${r.first ? `${r.first.file ? `${r.first.file}, ` : ''}${r.first.where}, base ${r.first.base}, branch ${r.first.branch}` : 'file sets differ'}`
  }

  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${check}: ${summary}\n`)
  for (const line of r.same ? [] : describe(r)) process.stdout.write(`${line}\n`)
  writeRecord(values.record, { check, ok, items: r.items, summary, details: { base, branch, same: r.same, first: r.first ?? null, missing: r.missing ?? [], extra: r.extra ?? [], differing: r.differing ?? [] } })
  process.exit(ok ? EXIT.ok : EXIT.failed)
}

main()
