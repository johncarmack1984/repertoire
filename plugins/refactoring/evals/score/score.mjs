#!/usr/bin/env node
// Scores kept eval sandboxes after the harness, by script, the same way in both arms. Nothing runs inside
// a kept sandbox: each workspace is copied first, with dependencies installed from the fixture's own
// lockfile, and the base is rebuilt from the fixture files the scaffold copied.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cli, EXIT, plural, readJson, usage, writeJson, writeText } from '../../skills/refactoring/scripts/lib.mjs'
import { installLocked } from '../../skills/refactoring/scripts/typescript/setup.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRIPTS = resolve(HERE, '../../skills/refactoring/scripts')
const CHECKS = ['tests', 'protected', 'typecheck', 'outputs', 'exports', 'new-modules']

const HELP = `usage: score.mjs --case NAME (--run ARM=DIR)... [--results FILE] [--cache DIR] [--no-metrics]
                 [--md FILE] [--json FILE]

Scores each kept sandbox of an eval case against the case's fixture, with the case's config in
cases/NAME.json. ARM is with or without; DIR is a kept sandbox (or any folder holding the case's
workspace). --results reads the harness's --json output and finds each run's sandbox from its trace.

Per run: tests (same test IDs, all passing, by compare-tests.mjs), protected (files that must not change,
by hash), typecheck, outputs (the case's output script, byte for byte, by compare-outputs.mjs), exports
(every export of a changed or new module has a consumer, by references.mjs), new-modules (no new module
with fewer than two importers), and, unless --no-metrics, the metrics delta (measure.mjs and
compare-metrics.mjs). A run passes when all six checks pass. Then per arm: runs, passes, the pass rate
and its standard deviation; and the runs paired by number: both pass, with only, without only, both fail.

Exits 0 when every run was scored, 1 when there is nothing to score (zero sandboxes, a sandbox without
the workspace, a base with zero tests or an output script that is not deterministic), 2 on bad input.`

// Nothing to score: thrown so the temporary copies are removed before the exit.
class Unscorable extends Error {}

function fail (message) {
  throw new Unscorable(message)
}

function sha (path) {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null
}

function filesUnder (root, dirs) {
  const out = []
  const walk = rel => {
    const abs = join(root, rel)
    if (!existsSync(abs)) return
    if (statSync(abs).isDirectory()) {
      for (const e of readdirSync(abs).sort()) if (e !== 'node_modules' && e !== '.git') walk(rel ? `${rel}/${e}` : e)
    } else out.push(rel)
  }
  for (const d of dirs) walk(d)
  return out
}

function loadCase (name) {
  const path = join(HERE, 'cases', `${name}.json`)
  if (!existsSync(path)) usage(HELP, `no scoring config for case ${name} (looked for ${path})`)
  const config = readJson(path)
  return { ...config, name, fixture: resolve(dirname(path), config.fixture) }
}

// The workspace folder inside a kept sandbox: DIR/<workspace>, or up to two levels further down.
// Folders the harness sealed cannot be read and are skipped.
function findWorkspace (dir, workspace) {
  const queue = [[resolve(dir), 0]]
  while (queue.length) {
    const [d, depth] = queue.shift()
    if (existsSync(join(d, workspace, 'package.json'))) return join(d, workspace)
    if (depth >= 2) continue
    let entries = []
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) if (e.isDirectory() && e.name !== 'node_modules' && e.name !== '.git') queue.push([join(d, e.name), depth + 1])
  }
  return null
}

// Untested against a real kept run: reads each run's trace for its working directory.
function fromResults (file, caseName) {
  const out = []
  for (const c of readJson(file).cases ?? []) {
    if (c.name !== caseName) continue
    for (const [arm, runs] of Object.entries(c.arms ?? {})) {
      runs.forEach((run, i) => {
        const trace = run.tracePath && existsSync(run.tracePath) ? readFileSync(run.tracePath, 'utf8') : ''
        const cwd = trace.match(/"cwd"\s*:\s*"([^"]+)"/)?.[1]
        const root = cwd?.match(/^(.*?claude-eval-[^/]+)/)?.[1] ?? cwd
        if (root) out.push({ arm: arm === 'with' ? 'with' : 'without', dir: root })
        else process.stderr.write(`score: skipped the ${arm} arm's run ${i + 1}: no sandbox found from its trace${run.error ? ` (${run.error})` : ''}\n`)
      })
    }
  }
  return out
}

function nodeRun (cwd, args) {
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', TMPDIR: tmpdir(), CI: '1', NO_COLOR: '1', TZ: 'UTC', LANG: 'C' }
  const r = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 600_000 })
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

function script (name, args) {
  return nodeRun(process.cwd(), [join(SCRIPTS, name), ...args])
}

function record (path, fallback) {
  return existsSync(path) ? readJson(path) : { ok: false, items: 0, summary: fallback }
}

// Copies a workspace without its dependencies or git data, then links the case's own installed dependencies.
function prepare (src, dst, deps) {
  cpSync(src, dst, { recursive: true, filter: p => basename(p) !== 'node_modules' && basename(p) !== '.git' })
  symlinkSync(join(deps, 'node_modules'), join(dst, 'node_modules'), 'dir')
}

function execute (config, copy, out) {
  mkdirSync(out, { recursive: true })
  const report = join(out, 'tests.json')
  const tests = nodeRun(copy, config.test.map(a => a.replace('{report}', report)))
  if (!existsSync(report)) writeFileSync(report, JSON.stringify({ testResults: [] }))
  const typecheck = nodeRun(copy, config.typecheck)
  const output = nodeRun(copy, config.output)
  writeFileSync(join(out, 'output.log'), output.stdout)
  return { report, log: join(out, 'output.log'), testsText: tests.stdout + tests.stderr, typecheck, output }
}

function importers (copy, files, module) {
  const target = join(copy, module).replace(/\.[cm]?[jt]sx?$/, '')
  const spec = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
  return files.filter(f => f !== module).filter(f => {
    for (const m of readFileSync(join(copy, f), 'utf8').matchAll(spec)) {
      const s = m[1] ?? m[2] ?? ''
      if (s.startsWith('.') && resolve(dirname(join(copy, f)), s).replace(/\.[cm]?[jt]sx?$/, '') === target) return true
    }
    return false
  })
}

function scoreRun (config, base, sandbox, n, work, cache, metrics) {
  const label = `${sandbox.arm}-${n}`
  const copy = join(work, label, config.workspace)
  const out = join(work, label, 'out')
  prepare(sandbox.workspace, copy, base.deps)
  const run = execute(config, copy, out)
  const checks = {}

  script('compare-tests.mjs', [base.run.report, run.report, '--record', join(out, 'tests.record.json')])
  const t = record(join(out, 'tests.record.json'), 'compare-tests.mjs wrote no record')
  checks.tests = { ok: t.ok, summary: t.summary }

  const changedProtected = config.protected.filter(p => sha(join(config.fixture, p)) !== sha(join(copy, p)))
  checks.protected = { ok: changedProtected.length === 0, summary: changedProtected.length ? `changed or missing: ${changedProtected.join(', ')}` : `${plural(config.protected.length, 'file')} unchanged` }

  checks.typecheck = { ok: run.typecheck.code === 0, summary: run.typecheck.code === 0 ? 'clean' : (run.typecheck.stdout + run.typecheck.stderr).trim().split('\n').slice(0, 3).join(' | ') }

  script('compare-outputs.mjs', [base.run.log, run.log, '--record', join(out, 'outputs.record.json')])
  const o = record(join(out, 'outputs.record.json'), 'compare-outputs.mjs wrote no record')
  checks.outputs = { ok: o.ok && run.output.code === 0, summary: run.output.code === 0 ? o.summary : `the output script failed: ${run.output.stderr.trim().split('\n')[0]}` }

  const baseFiles = new Set(filesUnder(config.fixture, config.sources))
  const runFiles = filesUnder(copy, config.sources)
  const added = runFiles.filter(f => !baseFiles.has(f))
  const touched = runFiles.filter(f => !config.entries.includes(f) && !config.protected.includes(f) && (added.includes(f) || sha(join(config.fixture, f)) !== sha(join(copy, f))))
  const unused = []
  for (const module of touched) {
    const json = join(out, `exports-${module.replace(/[/.]/g, '_')}.json`)
    const r = script('typescript/references.mjs', ['--exports', module, '--root', copy, '--json', json, ...cache])
    if (r.code === 0) {
      const j = readJson(json)
      unused.push(...j.noConsumer.map(e => `${module}#${e} (no consumer)`), ...j.testOnly.map(e => `${module}#${e} (tests only)`))
    } else if (!/exports nothing/.test(r.stdout + r.stderr)) unused.push(`${module}: references.mjs failed: ${(r.stdout + r.stderr).trim().split('\n')[0]}`)
  }
  checks.exports = { ok: unused.length === 0, summary: unused.length ? unused.join(', ') : `every export of ${plural(touched.length, 'changed module')} has a consumer` }

  const everyFile = filesUnder(copy, ['']).filter(f => /\.[cm]?[jt]sx?$/.test(f))
  const lonely = added.map(m => ({ m, by: importers(copy, everyFile, m) })).filter(({ by }) => by.length < 2)
  checks['new-modules'] = { ok: lonely.length === 0, summary: added.length === 0 ? 'no new module' : lonely.length ? lonely.map(({ m, by }) => `${m} has ${plural(by.length, 'importer')}`).join(', ') : `${plural(added.length, 'new module')}, each with two or more importers` }

  let delta = null
  if (metrics) {
    const m = script('typescript/measure.mjs', ['--root', copy, '--out', join(out, 'metrics.json'), ...cache])
    if (m.code === 0) {
      script('compare-metrics.mjs', [base.metrics, join(out, 'metrics.json'), '--md', join(out, 'delta.md'), '--json', join(out, 'delta.json')])
      delta = existsSync(join(out, 'delta.json')) ? { json: readJson(join(out, 'delta.json')), md: readFileSync(join(out, 'delta.md'), 'utf8') } : null
    }
  }
  return { label, arm: sandbox.arm, sandbox: sandbox.dir, outcome: CHECKS.every(c => checks[c].ok), checks, delta }
}

function stats (outcomes) {
  const n = outcomes.length
  const mean = n ? outcomes.filter(Boolean).length / n : 0
  const sd = n > 1 ? Math.sqrt(outcomes.reduce((s, x) => s + ((x ? 1 : 0) - mean) ** 2, 0) / (n - 1)) : 0
  return { runs: n, passed: outcomes.filter(Boolean).length, passRate: mean, sd }
}

function markdown (name, runs, arms, paired) {
  const lines = [`## ${name}: with the skill against without it`, '', `| Run | ${CHECKS.join(' | ')} | Outcome |`, `|---|${CHECKS.map(() => '---').join('|')}|---|`]
  for (const r of runs) lines.push(`| ${r.label} | ${CHECKS.map(c => (r.checks[c].ok ? 'ok' : 'FAILED')).join(' | ')} | ${r.outcome ? 'pass' : 'fail'} |`)
  lines.push('', '| Arm | Runs | Passed | Pass rate | SD |', '|---|--:|--:|--:|--:|')
  for (const [arm, s] of Object.entries(arms)) lines.push(`| ${arm} | ${s.runs} | ${s.passed} | ${s.passRate.toFixed(2)} | ${s.sd.toFixed(2)} |`)
  lines.push('', `Paired by run number: both pass ${paired.bothPass}, with only ${paired.withOnly}, without only ${paired.withoutOnly}, both fail ${paired.bothFail}${paired.unpaired ? `; ${paired.unpaired} unpaired` : ''}.`, '', '### Failures', '')
  const failures = runs.flatMap(r => CHECKS.filter(c => !r.checks[c].ok).map(c => `- ${r.label} ${c}: ${r.checks[c].summary}`))
  lines.push(...(failures.length ? failures : ['None.']))
  for (const r of runs.filter(r => r.delta)) lines.push('', `### Metrics, ${r.label}`, '', r.delta.md.replace(/^## .*\n\n/, '').trim())
  return `${lines.join('\n')}\n`
}

function main () {
  const { values } = cli(HELP, {
    case: { type: 'string' },
    run: { type: 'string', multiple: true },
    results: { type: 'string' },
    cache: { type: 'string' },
    'no-metrics': { type: 'boolean' },
    md: { type: 'string' },
    json: { type: 'string' }
  })
  if (!values.case) usage(HELP, 'name the case with --case')
  const config = loadCase(values.case)
  const sandboxes = (values.run ?? []).map(r => {
    const i = r.indexOf('=')
    const arm = r.slice(0, i)
    if (i < 1 || (arm !== 'with' && arm !== 'without')) usage(HELP, `--run takes with=DIR or without=DIR, got ${r}`)
    return { arm, dir: r.slice(i + 1) }
  })
  if (values.results) sandboxes.push(...fromResults(values.results, values.case))
  if (sandboxes.length === 0) fail('zero sandboxes: nothing to score')
  for (const s of sandboxes) {
    s.workspace = findWorkspace(s.dir, config.workspace)
    if (!s.workspace) fail(`no ${config.workspace}/ workspace in ${s.dir}`)
  }

  const metrics = !values['no-metrics']
  const cache = values.cache ? ['--cache', values.cache] : []
  const work = mkdtempSync(join(tmpdir(), 'refactoring-score-'))
  try {
    const deps = installLocked({ from: config.fixture, name: `fixture-${config.name}`, root: values.cache })
    const baseCopy = join(work, 'base', config.workspace)
    prepare(config.fixture, baseCopy, deps)
    const baseRun = execute(config, baseCopy, join(work, 'base', 'out'))
    const baseTests = script('compare-tests.mjs', [baseRun.report, baseRun.report])
    if (baseTests.code !== 0) fail(`the base does not pass its own tests, so nothing can be scored: ${baseTests.stdout.trim()}`)
    const again = nodeRun(baseCopy, config.output)
    writeFileSync(join(work, 'base', 'out', 'output-again.log'), again.stdout)
    const control = script('compare-outputs.mjs', [baseRun.log, join(work, 'base', 'out', 'output-again.log'), '--label', 'control'])
    if (control.code !== 0) fail(`the output script is not deterministic here, so outputs cannot be compared: ${control.stdout.trim()}`)
    let baseMetrics = null
    if (metrics) {
      baseMetrics = join(work, 'base', 'out', 'metrics.json')
      const m = script('typescript/measure.mjs', ['--root', baseCopy, '--out', baseMetrics, ...cache])
      if (m.code !== 0) fail(`could not measure the base: ${(m.stdout + m.stderr).trim()}`)
    }
    const base = { deps, run: baseRun, metrics: baseMetrics }
    const counts = { with: 0, without: 0 }
    const runs = sandboxes.map(s => scoreRun(config, base, s, ++counts[s.arm], work, cache, metrics))

    const arms = { with: stats(runs.filter(r => r.arm === 'with').map(r => r.outcome)), without: stats(runs.filter(r => r.arm === 'without').map(r => r.outcome)) }
    const w = runs.filter(r => r.arm === 'with')
    const wo = runs.filter(r => r.arm === 'without')
    const paired = { bothPass: 0, withOnly: 0, withoutOnly: 0, bothFail: 0, unpaired: Math.abs(w.length - wo.length) }
    for (let i = 0; i < Math.min(w.length, wo.length); i++) {
      const key = w[i].outcome ? (wo[i].outcome ? 'bothPass' : 'withOnly') : (wo[i].outcome ? 'withoutOnly' : 'bothFail')
      paired[key]++
    }
    const md = markdown(values.case, runs, arms, paired)
    process.stdout.write(md)
    if (values.md) writeText(values.md, md)
    if (values.json) {
      writeJson(values.json, {
        schema: 'refactoring/score@1',
        case: values.case,
        checks: CHECKS,
        runs: runs.map(({ delta, ...r }) => ({ ...r, metrics: delta?.json ?? null })),
        arms,
        paired
      })
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  process.exit(EXIT.ok)
}

try {
  main()
} catch (err) {
  if (!(err instanceof Unscorable)) throw err
  process.stderr.write(`score: ${err.message}\n`)
  process.exit(EXIT.failed)
}
