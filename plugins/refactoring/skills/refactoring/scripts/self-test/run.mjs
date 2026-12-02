#!/usr/bin/env node
// Self-test for the language-neutral scripts. Every checker must fail on zero items and must find a planted
// difference; the fixtures are planted in a temporary directory and removed afterwards. Run: node run.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url)))
const TMP = mkdtempSync(join(tmpdir(), 'refactoring-self-test-'))
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Self Test',
  GIT_AUTHOR_EMAIL: 'self-test@example.invalid',
  GIT_COMMITTER_NAME: 'Self Test',
  GIT_COMMITTER_EMAIL: 'self-test@example.invalid'
}

function run (script, args) {
  const r = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

function put (rel, content) {
  const path = join(TMP, rel)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
  return path
}

function git (repo, ...args) {
  const r = spawnSync('git', ['-C', repo, '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

const jest = (tests) => JSON.stringify({
  testResults: Object.entries(Object.groupBy(tests, t => t.file)).map(([name, ts]) => ({
    name,
    status: ts.some(t => t.status === 'failed') ? 'failed' : 'passed',
    assertionResults: ts.map(t => ({ ancestorTitles: t.suite, title: t.title, status: t.status }))
  }))
})
const suite = (root, overrides = {}) => [
  { file: `${root}/test/pricing.test.ts`, suite: ['discount'], title: 'applies the member rate', status: 'passed' },
  { file: `${root}/test/pricing.test.ts`, suite: ['discount'], title: 'caps at fifty percent', status: 'passed' },
  { file: `${root}/test/cart.test.ts`, suite: ['cart'], title: 'totals the lines', status: 'passed' }
].map(t => ({ ...t, ...(overrides[t.title] ?? {}) }))

const metrics = (entities, lists = {}) => JSON.stringify({ schema: 'refactoring/metrics@1', layer: 'test', ref: 'r', commit: 'c', entities, lists })
const fn = (id, m) => ({ kind: 'function', id, file: id.split('#')[0], measures: m })

const tests = {
  'compare-outputs: identical logs pass' () {
    const a = put('out/base.log', 'step 1 x=0.1 y=2\nstep 2 x=0.30000000000000004 y=3\n')
    const b = put('out/same.log', 'step 1 x=0.1 y=2\nstep 2 x=0.30000000000000004 y=3\n')
    const r = run('compare-outputs.mjs', [a, b])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /identical: 2 lines/)
  },
  'compare-outputs: a one-ULP difference is found, with both values' () {
    const a = put('out/base2.log', 'step 1 x=0.1 y=2\nstep 2 x=0.30000000000000004 y=3\n')
    const b = put('out/ulp.log', 'step 1 x=0.1 y=2\nstep 2 x=0.3 y=3\n')
    const r = run('compare-outputs.mjs', [a, b])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /line 2, column 13/)
    assert.match(r.out, /0\.30000000000000004 {2}\(base\) {2}≠ {2}0\.3 {2}\(branch\)/)
    const c = put('out/base-eol.log', 'energy=0.31500000000000006\n')
    const d = put('out/branch-eol.log', 'energy=0.315\n')
    const eol = run('compare-outputs.mjs', [c, d])
    assert.equal(eol.code, 1, eol.out)
    assert.match(eol.out, /0\.31500000000000006 {2}\(base\) {2}≠ {2}0\.315 {2}\(branch\)/)
  },
  'compare-outputs: a missing last line is a difference' () {
    const a = put('out/long.log', 'a\nb\nc\n')
    const b = put('out/short.log', 'a\nb\n')
    const r = run('compare-outputs.mjs', [a, b])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /base has more lines/)
  },
  'compare-outputs: two empty files are zero items and fail' () {
    const a = put('out/empty-a.log', '')
    const b = put('out/empty-b.log', '')
    const r = run('compare-outputs.mjs', [a, b])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /nothing to compare/)
  },
  'compare-outputs: directories match file by file, and an extra or changed file is found' () {
    put('dts/base/index.d.ts', 'export declare function total(lines: Line[]): number;\n')
    put('dts/base/line.d.ts', 'export interface Line { price: number }\n')
    put('dts/same/index.d.ts', 'export declare function total(lines: Line[]): number;\n')
    put('dts/same/line.d.ts', 'export interface Line { price: number }\n')
    put('dts/extra/index.d.ts', 'export declare function total(lines: Line[]): number;\n')
    put('dts/extra/line.d.ts', 'export interface Line { price: number }\n')
    put('dts/extra/helpers.d.ts', 'export declare function round(n: number): number;\n')
    put('dts/changed/index.d.ts', 'export declare function total(lines: readonly Line[]): number;\n')
    put('dts/changed/line.d.ts', 'export interface Line { price: number }\n')
    assert.equal(run('compare-outputs.mjs', [join(TMP, 'dts/base'), join(TMP, 'dts/same'), '--label', 'surface']).code, 0)
    const extra = run('compare-outputs.mjs', [join(TMP, 'dts/base'), join(TMP, 'dts/extra')])
    assert.equal(extra.code, 1, extra.out)
    assert.match(extra.out, /only in branch: helpers\.d\.ts/)
    const changed = run('compare-outputs.mjs', [join(TMP, 'dts/base'), join(TMP, 'dts/changed')])
    assert.equal(changed.code, 1, changed.out)
    assert.match(changed.out, /index\.d\.ts, line 1, column 38/)
    assert.match(changed.out, /Line {2}\(base\) {2}≠ {2}readonly {2}\(branch\)/)
  },
  'compare-outputs: two empty directories are zero items and fail' () {
    mkdirSync(join(TMP, 'empty-dir-a'), { recursive: true })
    mkdirSync(join(TMP, 'empty-dir-b'), { recursive: true })
    const r = run('compare-outputs.mjs', [join(TMP, 'empty-dir-a'), join(TMP, 'empty-dir-b')])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /nothing to compare/)
  },
  'compare-outputs: a canary passes only when caught' () {
    const a = put('out/canary-base.log', 'x=1\n')
    const changed = put('out/canary-changed.log', 'x=2\n')
    const same = put('out/canary-same.log', 'x=1\n')
    assert.equal(run('compare-outputs.mjs', [a, changed, '--expect-different']).code, 0)
    const missed = run('compare-outputs.mjs', [a, same, '--expect-different'])
    assert.equal(missed.code, 1, missed.out)
    assert.match(missed.out, /canary missed/)
  },
  'compare-outputs: a binary difference names the byte' () {
    const a = put('out/a.bin', Buffer.from([1, 0, 2, 3]))
    const b = put('out/b.bin', Buffer.from([1, 0, 9, 3]))
    const r = run('compare-outputs.mjs', [a, b])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /byte 2/)
  },
  'compare-tests: the same tests passing on both sides pass, across different roots' () {
    const a = put('reports/base.json', jest(suite('/tmp/base')))
    const b = put('reports/branch.json', jest(suite('/home/dev/repo')))
    const r = run('compare-tests.mjs', [a, b])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /3 tests, same IDs, all passing/)
  },
  'compare-tests: a removed test, a failing test, and a newly skipped test are each found' () {
    const a = put('reports/base-full.json', jest(suite('/r')))
    const removed = put('reports/removed.json', jest(suite('/r').slice(0, 2)))
    const failing = put('reports/failing.json', jest(suite('/r', { 'totals the lines': { status: 'failed' } })))
    const skipped = put('reports/skipped.json', jest(suite('/r', { 'caps at fifty percent': { status: 'skipped' } })))
    const rr = run('compare-tests.mjs', [a, removed])
    assert.equal(rr.code, 1, rr.out)
    assert.match(rr.out, /removed \(1\):\n {2}cart\.test\.ts > cart > totals the lines/)
    const rf = run('compare-tests.mjs', [a, failing])
    assert.equal(rf.code, 1, rf.out)
    assert.match(rf.out, /1 test failing on the branch/)
    const rs = run('compare-tests.mjs', [a, skipped])
    assert.equal(rs.code, 1, rs.out)
    assert.match(rs.out, /newly skipped \(1\)/)
  },
  'compare-tests: a red base and an empty report both fail' () {
    const red = put('reports/red.json', jest(suite('/r', { 'totals the lines': { status: 'failed' } })))
    const ok = put('reports/ok.json', jest(suite('/r')))
    const empty = put('reports/empty.json', JSON.stringify({ testResults: [] }))
    const rr = run('compare-tests.mjs', [red, ok])
    assert.equal(rr.code, 1, rr.out)
    assert.match(rr.out, /the base is red/)
    const re = run('compare-tests.mjs', [empty, empty])
    assert.equal(re.code, 1, re.out)
    assert.match(re.out, /holds no tests/)
  },
  'compare-tests: JUnit XML reports, with a planted failure' () {
    const xml = body => `<?xml version="1.0"?>\n<testsuites><testsuite name="pricing">${body}</testsuite></testsuites>\n`
    const pass = '<testcase classname="test/pricing.test.ts" name="discount &gt; applies the member rate"/><testcase classname="test/pricing.test.ts" name="discount &gt; caps"></testcase>'
    const fail = '<testcase classname="test/pricing.test.ts" name="discount &gt; applies the member rate"/><testcase classname="test/pricing.test.ts" name="discount &gt; caps"><failure message="expected 50"/></testcase>'
    const a = put('reports/base.xml', xml(pass))
    const b = put('reports/same.xml', xml(pass))
    const c = put('reports/fail.xml', xml(fail))
    assert.equal(run('compare-tests.mjs', [a, b]).code, 0)
    const r = run('compare-tests.mjs', [a, c])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /discount > caps/)
  },
  'compare-metrics: a planted rise is named, and --fail-on-rise fails on it' () {
    const a = put('m/before.json', metrics([fn('src/a.ts#total', { cognitive: 3, cyclomatic: 2 }), fn('src/a.ts#round', { cognitive: 0, cyclomatic: 1 })], { cycles: [] }))
    const b = put('m/after.json', metrics([fn('src/a.ts#total', { cognitive: 5, cyclomatic: 2 }), fn('src/a.ts#round', { cognitive: 0, cyclomatic: 1 })], { cycles: ['src/a.ts → src/b.ts → src/a.ts'] }))
    const r = run('compare-metrics.mjs', [a, b])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /\| function \| cognitive \| 3 \| 5 \| \+2 \| 3 \| 5 \| \+2 \|/)
    assert.match(r.out, /function `src\/a\.ts#total` cognitive: 3 → 5/)
    assert.match(r.out, /new in cycles: `src\/a\.ts → src\/b\.ts → src\/a\.ts`/)
    assert.equal(run('compare-metrics.mjs', [a, b, '--fail-on-rise']).code, 1)
  },
  'compare-metrics: a moved function pairs by --rename, and nothing rose' () {
    const a = put('m/move-before.json', metrics([fn('src/order.ts#Order.discount', { cognitive: 4 })]))
    const b = put('m/move-after.json', metrics([fn('src/pricing.ts#memberDiscount', { cognitive: 2 })]))
    const r = run('compare-metrics.mjs', [a, b, '--rename', 'src/order.ts#Order.discount=src/pricing.ts#memberDiscount', '--fail-on-rise'])
    assert.equal(r.code, 0, r.out)
    assert.match(r.out, /`src\/pricing\.ts#memberDiscount` \| changed \| cognitive 4 → 2/)
    assert.match(r.out, /Nothing rose\./)
  },
  'compare-metrics: zero entities fail' () {
    const a = put('m/none.json', metrics([]))
    const b = put('m/some.json', metrics([fn('src/a.ts#f', { cognitive: 1 })]))
    const r = run('compare-metrics.mjs', [a, b])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /nothing to compare/)
  },
  'verdict: PROVEN, PARTLY PROVEN and NOT PROVEN from records' () {
    const rec = (name, check, ok, items = 3) => put(`v/${name}.json`, JSON.stringify({ schema: 'refactoring/record@1', check, ok, items, summary: `${check} ${ok ? 'ok' : 'failed'}` }))
    const t = rec('tests', 'tests', true)
    const tf = rec('test-files', 'test-files', true)
    const o = rec('outputs', 'outputs', true)
    const c = rec('control', 'control', true)
    const k = rec('canary', 'canary', true)
    const kMissed = rec('canary-missed', 'canary', false)
    const zero = rec('outputs-zero', 'outputs', true, 0)
    const d = put('v/differential.log', '# old and new side by side\nok memberDiscount\nok salesTax\n')
    const dBad = put('v/differential-bad.log', 'ok memberDiscount\nMISMATCH salesTax old=0.1 new=0.1000000001\n')
    const all = ['--record', t, '--record', tf, '--record', o, '--record', c, '--record', k]
    const proven = run('verdict.mjs', [...all, '--differential-log', d])
    assert.equal(proven.code, 0, proven.out)
    assert.match(proven.out, /VERDICT: PROVEN/)
    const partly = run('verdict.mjs', ['--record', t, '--record', tf, '--record', o])
    assert.equal(partly.code, 3, partly.out)
    assert.match(partly.out, /VERDICT: PARTLY PROVEN/)
    assert.match(partly.out, /base against base not run/)
    const missed = run('verdict.mjs', ['--record', t, '--record', tf, '--record', o, '--record', c, '--record', kMissed, '--differential-log', d])
    assert.equal(missed.code, 1, missed.out)
    assert.match(missed.out, /VERDICT: NOT PROVEN/)
    const mismatch = run('verdict.mjs', [...all, '--differential-log', dBad])
    assert.equal(mismatch.code, 1, mismatch.out)
    assert.match(mismatch.out, /MISMATCH salesTax/)
    const zeroItems = run('verdict.mjs', ['--record', t, '--record', tf, '--record', zero])
    assert.equal(zeroItems.code, 1, zeroItems.out)
    const noTests = run('verdict.mjs', ['--record', o, '--record', c, '--record', k])
    assert.equal(noTests.code, 1, noTests.out)
  },
  'verdict: no evidence at all is NOT PROVEN' () {
    mkdirSync(join(TMP, 'v-empty'), { recursive: true })
    const r = run('verdict.mjs', ['--records', join(TMP, 'v-empty')])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /zero records/)
  },
  'verdict: test-files from git finds a changed test file and passes a source-only change' () {
    const repo = join(TMP, 'repo')
    put('repo/src/pricing.ts', 'export const rate = 0.1\n')
    put('repo/test/pricing.test.ts', 'it("rates", () => {})\n')
    git(repo, 'init', '-q')
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'base')
    const base = git(repo, 'rev-parse', 'HEAD').trim()
    const t = put('v2/tests.json', JSON.stringify({ schema: 'refactoring/record@1', check: 'tests', ok: true, items: 1, summary: 'ok' }))
    const none = run('verdict.mjs', ['--record', t, '--repo', repo, '--base', base])
    assert.equal(none.code, 1, none.out)
    assert.match(none.out, /nothing to prove/)
    writeFileSync(join(repo, 'src/pricing.ts'), 'export const rate = 1 / 10\n')
    const src = run('verdict.mjs', ['--record', t, '--repo', repo, '--base', base])
    assert.equal(src.code, 3, src.out)
    assert.match(src.out, /test-files {4}ok/)
    writeFileSync(join(repo, 'test/pricing.test.ts'), 'it("rates", () => { expect(1).toBe(1) })\n')
    const changed = run('verdict.mjs', ['--record', t, '--repo', repo, '--base', base])
    assert.equal(changed.code, 1, changed.out)
    assert.match(changed.out, /test files changed: test\/pricing\.test\.ts/)
  }
}

let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try {
    test()
    process.stdout.write(`ok   ${name}\n`)
  } catch (err) {
    failed++
    process.stdout.write(`FAIL ${name}\n${err.message}\n`)
  }
}
rmSync(TMP, { recursive: true, force: true })
process.stdout.write(`${Object.keys(tests).length - failed} of ${Object.keys(tests).length} passed\n`)
if (failed) process.exit(1)
