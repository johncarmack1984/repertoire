#!/usr/bin/env node
// The identity verdict, computed from the records the comparators wrote. Nothing in it is typed by hand.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { EXIT, cli, plural, readJson, readText, usage, writeJson } from './lib.mjs'

const HELP = `usage: verdict.mjs [--record FILE]... [--records DIR] [--differential-log FILE]
                  [--repo DIR --base REF [--test-pattern REGEX]] [--json FILE]

Computes the identity verdict of a refactor from the evidence the other scripts recorded:

  tests         compare-tests.mjs on the base and branch reports: same IDs, all passing, none newly skipped
  test-files    computed here from git (--repo, --base): no test file added, changed, or deleted
  outputs       compare-outputs.mjs on each output log, base against branch: identical
  control       compare-outputs.mjs --label control, base against base: identical (the run is deterministic)
  canary        compare-outputs.mjs --expect-different, base against a deliberately changed copy: caught
  differential  --differential-log: one line per call compared, "ok <name>" or "MISMATCH <name> <values>"

PROVEN when all six hold. PARTLY PROVEN when tests and test-files hold, nothing failed, and some of the
rest are missing; the missing ones are named. NOT PROVEN otherwise, including any check over zero items.
Exits 0 for PROVEN, 3 for PARTLY PROVEN, 1 for NOT PROVEN, 2 on bad input.

  --test-pattern REGEX  what counts as a test file (default: test or spec directories and file suffixes)`

const ORDER = ['tests', 'test-files', 'outputs', 'control', 'canary', 'differential']
const MEANING = {
  tests: 'no test-identity record (run compare-tests.mjs on base and branch reports)',
  'test-files': 'test files not checked (pass --repo and --base)',
  outputs: 'no output log compared, so outputs the tests cannot see are unchecked',
  control: 'base against base not run, so the logs are not shown to be deterministic',
  canary: 'no canary run, so the comparison is not shown to catch a change',
  differential: 'no function-boundary differential check'
}
const DEFAULT_TESTS = '(^|/)(__tests__|__mocks__|tests?|specs?)/|[._-](test|spec)s?\\.[^/]+$|_test\\.[^/]+$'

function git (repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function testFilesRecord (repo, base, pattern) {
  let changed
  try {
    const diff = git(repo, ['diff', '--name-status', '-M', base]).split('\n').filter(Boolean)
    const untracked = git(repo, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)
    changed = [...diff.map(l => l.split('\t').slice(1).join(' -> ')), ...untracked]
  } catch (err) {
    process.stderr.write(`git failed in ${repo}: ${err.stderr || err.message}\n`)
    process.exit(EXIT.usage)
  }
  const re = new RegExp(pattern)
  const tests = changed.filter(p => p.split(' -> ').some(part => re.test(part)))
  const items = changed.length
  const ok = items > 0 && tests.length === 0
  const summary = items === 0
    ? `no change against ${base}: nothing to prove`
    : tests.length ? `test files changed: ${tests.join(', ')}` : `no test file changed (${plural(items, 'file')} changed against ${base})`
  return { check: 'test-files', ok, items, summary, details: { base, changed, tests } }
}

function differentialRecord (path) {
  const lines = readText(path).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
  const mismatches = lines.filter(l => l.startsWith('MISMATCH'))
  const unknown = lines.filter(l => !l.startsWith('ok ') && !l.startsWith('MISMATCH'))
  const items = lines.length - unknown.length
  const ok = items > 0 && mismatches.length === 0 && unknown.length === 0
  const summary = items === 0
    ? 'the differential log holds no comparisons'
    : mismatches.length ? `${plural(mismatches.length, 'mismatch', 'mismatches')}; first: ${mismatches[0]}` : `${plural(items, 'call')} compared, no mismatch`
  return { check: 'differential', ok, items, summary: unknown.length ? `${summary}; ${unknown.length} unreadable lines` : summary, details: { log: path, mismatches: mismatches.slice(0, 20) } }
}

function main () {
  const { values } = cli(HELP, {
    record: { type: 'string', multiple: true },
    records: { type: 'string' },
    'differential-log': { type: 'string' },
    repo: { type: 'string' },
    base: { type: 'string' },
    'test-pattern': { type: 'string' },
    json: { type: 'string' }
  })
  if (Boolean(values.repo) !== Boolean(values.base)) usage(HELP, '--repo and --base go together')

  const records = []
  const files = [...(values.record ?? [])]
  if (values.records) {
    for (const f of readdirSync(values.records).filter(f => f.endsWith('.json')).sort()) files.push(join(values.records, f))
  }
  for (const f of files) {
    const r = readJson(f)
    if (r.schema !== 'refactoring/record@1') usage(HELP, `${f} is not a refactoring record`)
    records.push({ ...r, file: f })
  }
  if (values['differential-log']) records.push(differentialRecord(values['differential-log']))
  if (values.repo) records.push(testFilesRecord(values.repo, values.base, values['test-pattern'] ?? DEFAULT_TESTS))

  const byCheck = new Map()
  for (const r of records) {
    if (!byCheck.has(r.check)) byCheck.set(r.check, [])
    byCheck.get(r.check).push(r)
  }
  const status = check => {
    const rs = byCheck.get(check)
    if (!rs?.length) return 'missing'
    return rs.every(r => r.ok && r.items > 0) ? 'ok' : 'failed'
  }
  const checks = [...ORDER, ...[...byCheck.keys()].filter(c => !ORDER.includes(c)).sort()]
  const failed = checks.filter(c => status(c) === 'failed')
  const missing = ORDER.filter(c => status(c) === 'missing')

  let verdict
  if (records.length === 0) verdict = 'NOT PROVEN'
  else if (failed.length || status('tests') !== 'ok' || status('test-files') !== 'ok') verdict = 'NOT PROVEN'
  else if (missing.length) verdict = 'PARTLY PROVEN'
  else verdict = 'PROVEN'

  const lines = [`VERDICT: ${verdict}`]
  for (const c of checks) {
    const rs = byCheck.get(c) ?? []
    const s = status(c)
    const text = rs.length ? rs.map(r => r.summary).join(' | ') : MEANING[c]
    lines.push(`  ${c.padEnd(13)} ${s === 'ok' ? 'ok     ' : s === 'failed' ? 'FAILED ' : 'missing'} ${text}`)
  }
  if (records.length === 0) lines.push('No evidence given: a verdict over zero records proves nothing.')
  if (verdict !== 'PROVEN') {
    const gaps = [...failed.map(c => `${c} failed`), ...missing.map(c => MEANING[c])]
    if (gaps.length) lines.push(`Not proven: ${gaps.join('; ')}.`)
  }
  lines.push('Still unproven whatever the verdict: paths no test or scenario reaches, platforms not run, and timing. Name them in the report.')
  process.stdout.write(`${lines.join('\n')}\n`)
  if (values.json) {
    writeJson(values.json, { schema: 'refactoring/verdict@1', verdict, checks: Object.fromEntries(checks.map(c => [c, { status: status(c), records: (byCheck.get(c) ?? []).map(r => ({ ok: r.ok, items: r.items, summary: r.summary })) }])) })
  }
  process.exit(verdict === 'PROVEN' ? EXIT.ok : verdict === 'PARTLY PROVEN' ? EXIT.partly : EXIT.failed)
}

main()
