#!/usr/bin/env node
// Test identity: the branch runs the same tests as the base, by ID, all passing, none newly skipped.
import { EXIT, cli, plural, readText, usage, writeRecord } from './lib.mjs'

const HELP = `usage: compare-tests.mjs <base-report> <branch-report> [--record FILE]

Reads two test reports, each either Jest-style JSON (vitest --reporter=json, jest --json) or JUnit XML
(vitest --reporter=junit, cargo nextest, pytest --junitxml, and most other runners), and checks that the
branch has the same test IDs as the base, that every test passes in both, and that none became skipped.
A test's ID is its file, relative to the report's common test directory, then its suite names and title.
Exits 0 when all of that holds, 1 when it does not or a report holds no tests, 2 on bad input.

  --record FILE   write the result as JSON for verdict.mjs`

const STATUS = {
  passed: 'passed',
  pass: 'passed',
  failed: 'failed',
  fail: 'failed',
  error: 'failed',
  broken: 'failed',
  skipped: 'skipped',
  pending: 'skipped',
  todo: 'skipped',
  disabled: 'skipped'
}

function decodeXml (s) {
  return s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
    const named = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()]
    if (named) return named
    return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  })
}

function attrs (s) {
  const out = {}
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"|([\w:.-]+)\s*=\s*'([^']*)'/g)) {
    out[m[1] ?? m[3]] = decodeXml(m[2] ?? m[4])
  }
  return out
}

function fromJest (report) {
  if (!Array.isArray(report.testResults)) throw new Error('no testResults array: not a Jest-style JSON report')
  const tests = []
  for (const file of report.testResults) {
    const path = String(file.name ?? file.testFilePath ?? '')
    for (const t of file.assertionResults ?? []) {
      const title = [...(t.ancestorTitles ?? []), t.title ?? t.fullName ?? ''].join(' > ')
      tests.push({ file: path, title, status: STATUS[String(t.status).toLowerCase()] ?? 'failed' })
    }
    // A file that failed to load has no assertion results but a failure message: count it as a failed test.
    if ((file.assertionResults ?? []).length === 0 && file.status === 'failed') {
      tests.push({ file: path, title: '(file failed to run)', status: 'failed' })
    }
  }
  return tests
}

function fromJunit (xml) {
  const tests = []
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const a = attrs(m[1])
    const body = m[2] ?? ''
    let status = 'passed'
    if (/<(failure|error)\b/.test(body)) status = 'failed'
    else if (/<skipped\b/.test(body)) status = 'skipped'
    tests.push({ file: a.file ?? a.classname ?? '', title: a.name ?? '', status })
  }
  return tests
}

function load (path) {
  const text = readText(path)
  const head = text.trimStart()[0]
  try {
    if (head === '{') return fromJest(JSON.parse(text))
    if (head === '<') return fromJunit(text)
  } catch (err) {
    process.stderr.write(`${path}: ${err.message}\n`)
    process.exit(EXIT.usage)
  }
  process.stderr.write(`${path}: neither JSON nor XML\n`)
  process.exit(EXIT.usage)
}

function commonDir (paths) {
  const dirs = paths.filter(Boolean).map(p => p.replaceAll('\\', '/').split('/').slice(0, -1))
  if (dirs.length === 0) return ''
  let n = dirs[0].length
  for (const d of dirs) {
    let i = 0
    while (i < n && i < d.length && d[i] === dirs[0][i]) i++
    n = i
  }
  return n === 0 ? '' : `${dirs[0].slice(0, n).join('/')}/`
}

// IDs keyed with an occurrence count, so two tests with the same name both count.
function index (tests) {
  const root = commonDir(tests.map(t => t.file))
  const byId = new Map()
  const seen = new Map()
  for (const t of tests) {
    const base = `${t.file.replaceAll('\\', '/').slice(root.length)} > ${t.title}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    byId.set(n === 1 ? base : `${base} #${n}`, t.status)
  }
  return byId
}

function counts (byId) {
  const c = { total: byId.size, passed: 0, failed: 0, skipped: 0 }
  for (const s of byId.values()) c[s]++
  return c
}

function list (title, ids) {
  if (ids.length === 0) return []
  return [`${title} (${ids.length}):`, ...ids.slice(0, 20).map(id => `  ${id}`), ...(ids.length > 20 ? [`  … and ${ids.length - 20} more`] : [])]
}

function main () {
  const { values, positionals } = cli(HELP, { record: { type: 'string' } })
  if (positionals.length !== 2) usage(HELP, 'give exactly two reports: <base-report> <branch-report>')
  const base = index(load(positionals[0]))
  const branch = index(load(positionals[1]))
  const cb = counts(base)
  const cr = counts(branch)

  const added = [...branch.keys()].filter(id => !base.has(id))
  const removed = [...base.keys()].filter(id => !branch.has(id))
  const baseRed = [...base].filter(([, s]) => s === 'failed').map(([id]) => id)
  const failing = [...branch].filter(([, s]) => s === 'failed').map(([id]) => id)
  const newlySkipped = [...branch].filter(([id, s]) => s === 'skipped' && base.get(id) === 'passed').map(([id]) => id)

  const problems = []
  if (cb.total === 0) problems.push('the base report holds no tests: a check over zero tests proves nothing')
  if (cr.total === 0) problems.push('the branch report holds no tests')
  if (baseRed.length) problems.push(`the base is red (${plural(baseRed.length, 'failing test')}): stop and report; a refactor starts from green`)
  if (added.length || removed.length) problems.push(`test IDs differ: ${added.length} added, ${removed.length} removed`)
  if (failing.length) problems.push(`${plural(failing.length, 'test')} failing on the branch`)
  if (newlySkipped.length) problems.push(`${plural(newlySkipped.length, 'test')} skipped on the branch that passed on the base`)

  const ok = problems.length === 0
  const summary = ok
    ? `${plural(cb.total, 'test')}, same IDs, all passing (${cb.skipped} skipped in both)`
    : problems.join('; ')
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'} tests: ${summary}\n`)
  process.stdout.write(`base:   ${cb.total} total, ${cb.passed} passed, ${cb.failed} failed, ${cb.skipped} skipped\n`)
  process.stdout.write(`branch: ${cr.total} total, ${cr.passed} passed, ${cr.failed} failed, ${cr.skipped} skipped\n`)
  for (const line of [...list('red on the base', baseRed), ...list('added', added), ...list('removed', removed), ...list('failing on the branch', failing), ...list('newly skipped', newlySkipped)]) {
    process.stdout.write(`${line}\n`)
  }
  writeRecord(values.record, { check: 'tests', ok, items: Math.min(cb.total, cr.total), summary, details: { base: cb, branch: cr, added, removed, baseRed, failing, newlySkipped } })
  process.exit(ok ? EXIT.ok : EXIT.failed)
}

main()
