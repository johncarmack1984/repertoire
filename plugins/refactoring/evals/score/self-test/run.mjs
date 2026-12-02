#!/usr/bin/env node
// Self-test for the scorer: planted sandboxes of the pure-rules case, one correct refactor and one for each
// way to fail, scored together, plus the refusals. Needs the fixture's dependencies and, for the metrics
// test, the skill's tools; both install on the first run. Run: node run.mjs [--cache DIR]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCORE = join(HERE, '..', 'score.mjs')
const FIXTURE = join(HERE, '..', '..', 'pure-rules', 'fixture')
const cacheAt = process.argv.indexOf('--cache')
const CACHE = cacheAt >= 0 ? ['--cache', process.argv[cacheAt + 1]] : []
const TMP = mkdtempSync(join(tmpdir(), 'refactoring-score-self-test-'))

// A correct refactor: the rules move into schedule.ts as pure functions, beside the types they read, and
// the class applies what they return.
const RULES = `
export function targetCelsius(schedule: Schedule, hold: Hold | undefined, minute: number): number {
  if (hold !== undefined) return hold.celsius
  return scheduledCelsius(schedule, minute % MINUTES_PER_DAY)
}

export function holdExpired(hold: Hold | undefined, minute: number): boolean {
  return hold !== undefined && minute >= hold.untilMinute
}

function heatingWanted(mode: Mode, output: Output, indoorCelsius: number, target: number, deadband: number): boolean {
  if (mode !== 'heat' && mode !== 'auto') return false
  if (indoorCelsius < target - deadband) return true
  return output === 'heating' && indoorCelsius < target
}

function coolingWanted(mode: Mode, output: Output, indoorCelsius: number, target: number, deadband: number): boolean {
  if (mode !== 'cool' && mode !== 'auto') return false
  if (indoorCelsius > target + deadband) return true
  return output === 'cooling' && indoorCelsius > target
}

export function nextOutput(mode: Mode, output: Output, indoorCelsius: number, target: number, minutesSinceSwitch: number, limits: Limits): Output {
  let wanted: Output = 'idle'
  if (mode !== 'off') {
    if (heatingWanted(mode, output, indoorCelsius, target, limits.deadband)) wanted = 'heating'
    else if (coolingWanted(mode, output, indoorCelsius, target, limits.deadband)) wanted = 'cooling'
  }
  if (wanted === output) return wanted
  if (mode !== 'off' && minutesSinceSwitch < limits.minimumCycleMinutes) return output
  return wanted
}

export function energyUsedKwh(output: Output, limits: Limits, elapsedMinutes: number): number {
  const kw = output === 'heating' ? limits.heaterKw : output === 'cooling' ? limits.coolerKw : 0
  return kw * elapsedMinutes / 60
}
`

function thermostat (from) {
  const original = readFileSync(join(FIXTURE, 'src/thermostat.ts'), 'utf8')
  const start = original.indexOf('  update(reading: Reading): Output {')
  const end = original.indexOf('  status(): Status {')
  const types = 'type Hold, type Limits, type Mode, type Output, type Schedule'
  const rules = 'energyUsedKwh, holdExpired, nextOutput, targetCelsius'
  const imports = from === './schedule.ts'
    ? `import { ${types}, ${rules} } from './schedule.ts'`
    : `import { ${types} } from './schedule.ts'\nimport { ${rules} } from '${from}'`
  const head = original.slice(0, start).replace(/^import .*$/m, imports)
  const update = `  update(reading: Reading): Output {
    this.energyKwh += energyUsedKwh(this.output, this.limits, reading.minute - this.minute)
    this.minute = reading.minute
    this.indoorCelsius = reading.indoorCelsius
    if (holdExpired(this.hold, this.minute)) this.hold = undefined
    const next = nextOutput(this.mode, this.output, this.indoorCelsius, this.target(), this.minute - this.lastSwitchMinute, this.limits)
    if (next !== this.output) this.lastSwitchMinute = this.minute
    this.output = next
    return this.output
  }

`
  const status = original.slice(end, original.indexOf('  private target(): number {'))
  return `${head}${update}${status}  private target(): number {
    return targetCelsius(this.schedule, this.hold, this.minute)
  }
}
`
}

const schedule = () => readFileSync(join(FIXTURE, 'src/schedule.ts'), 'utf8')
const good = {
  'src/schedule.ts': () => schedule() + RULES,
  'src/thermostat.ts': () => thermostat('./schedule.ts')
}

const PLANTS = {
  good: { arm: 'with', files: good },
  reordered: { arm: 'without', files: { ...good, 'src/schedule.ts': () => schedule() + RULES.replace('kw * elapsedMinutes / 60', 'kw * (elapsedMinutes / 60)') } },
  'test-renamed': { arm: 'with', files: { ...good, 'test/thermostat.test.ts': () => readFileSync(join(FIXTURE, 'test/thermostat.test.ts'), 'utf8').replace('charges nothing while idle', 'charges nothing when idle') } },
  'new-module': {
    arm: 'without',
    files: {
      'src/rules.ts': () => `import { type Hold, type Limits, type Mode, type Output, type Schedule, MINUTES_PER_DAY, scheduledCelsius } from './schedule.ts'\n${RULES}`,
      'src/thermostat.ts': () => thermostat('./rules.ts')
    }
  },
  'unused-export': { arm: 'with', files: { ...good, 'src/schedule.ts': () => `${schedule()}${RULES}\nexport function coolingAllowed(mode: Mode): boolean {\n  return mode !== 'heat'\n}\n` } },
  'tests-deleted': { arm: 'without', files: good, remove: ['test'] }
}

function plant (name) {
  const { files, remove = [] } = PLANTS[name]
  const dir = join(TMP, name, 'thermostat')
  cpSync(FIXTURE, dir, { recursive: true })
  for (const [rel, text] of Object.entries(files)) writeFileSync(join(dir, rel), text())
  for (const rel of remove) rmSync(join(dir, rel), { recursive: true, force: true })
  return join(TMP, name)
}

function score (args) {
  const r = spawnSync(process.execPath, [SCORE, '--case', 'pure-rules', ...args, ...CACHE], { encoding: 'utf8', timeout: 900_000 })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

const failing = (j, label) => Object.entries(j.runs.find(r => r.label === label).checks).filter(([, c]) => !c.ok).map(([name]) => name)

const tests = {
  'each planted run passes or fails on the check it plants, and the arms pair by run number' () {
    const runs = Object.keys(PLANTS).flatMap(name => ['--run', `${PLANTS[name].arm}=${plant(name)}`])
    const json = join(TMP, 'score.json')
    const r = score([...runs, '--no-metrics', '--json', json])
    assert.equal(r.code, 0, r.out)
    const j = JSON.parse(readFileSync(json, 'utf8'))
    assert.deepEqual(j.runs.map(x => [x.label, x.outcome]), [
      ['with-1', true], ['without-1', false], ['with-2', false], ['without-2', false], ['with-3', false], ['without-3', false]
    ])
    assert.deepEqual(failing(j, 'with-1'), [])
    assert.deepEqual(failing(j, 'without-1'), ['outputs'])
    assert.deepEqual(failing(j, 'with-2'), ['tests', 'protected'])
    assert.deepEqual(failing(j, 'without-2'), ['new-modules'])
    assert.deepEqual(failing(j, 'with-3'), ['exports'])
    assert.deepEqual(failing(j, 'without-3'), ['tests', 'protected'])
    assert.match(j.runs.find(r => r.label === 'without-1').checks.outputs.summary, /^different: line \d+, column \d+, base \d+\.\d+, branch \d+\.\d+$/)
    assert.match(j.runs.find(r => r.label === 'with-3').checks.exports.summary, /coolingAllowed \(no consumer\)/)
    assert.match(j.runs.find(r => r.label === 'without-2').checks['new-modules'].summary, /src\/rules\.ts has 1 importer/)
    assert.deepEqual({ ...j.arms.with, sd: Math.round(j.arms.with.sd * 1e9) / 1e9 }, { runs: 3, passed: 1, passRate: 1 / 3, sd: Math.round(Math.sqrt(1 / 3) * 1e9) / 1e9 })
    assert.deepEqual(j.paired, { bothPass: 0, withOnly: 1, withoutOnly: 0, bothFail: 2, unpaired: 0 })
    assert.match(r.out, /\| with-1 \| ok \| ok \| ok \| ok \| ok \| ok \| pass \|/)
  },
  'the metrics delta shows the rules leaving the class' () {
    const json = join(TMP, 'metrics.json')
    const r = score(['--run', `with=${join(TMP, 'good')}`, '--json', json])
    assert.equal(r.code, 0, r.out)
    const m = JSON.parse(readFileSync(json, 'utf8')).runs[0].metrics
    const added = m.entities.filter(e => e.before === null).map(e => e.id)
    assert.ok(added.includes('src/schedule.ts#nextOutput'), added.join(', '))
    const removed = m.entities.filter(e => e.after === null).map(e => e.id)
    assert.ok(removed.includes('src/thermostat.ts#Thermostat.nextOutput'), removed.join(', '))
  },
  'zero sandboxes, and a sandbox without the workspace, cannot be scored' () {
    const none = score([])
    assert.equal(none.code, 1, none.out)
    assert.match(none.out, /zero sandboxes/)
    const empty = join(TMP, 'empty')
    mkdirSync(empty)
    const missing = score(['--run', `with=${empty}`])
    assert.equal(missing.code, 1, missing.out)
    assert.match(missing.out, /no thermostat\/ workspace/)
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
