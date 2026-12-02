#!/usr/bin/env node
// Self-test for the TypeScript layer: references.mjs and measure.mjs on a planted project, with every
// number pinned, so a tool upgrade that changes a measure fails here first. Needs the pinned tools; it
// installs them on the first run. Run: node run.mjs [--cache DIR]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(dirname(fileURLToPath(import.meta.url)))
const SCRIPTS = dirname(HERE)
const cacheAt = process.argv.indexOf('--cache')
const CACHE = cacheAt >= 0 ? ['--cache', process.argv[cacheAt + 1]] : []
const TMP = mkdtempSync(join(tmpdir(), 'refactoring-ts-self-test-'))
const REPO = join(TMP, 'shop')
const OUT = join(TMP, 'out')
const GIT_ENV = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Self Test',
  GIT_AUTHOR_EMAIL: 'self-test@example.invalid',
  GIT_COMMITTER_NAME: 'Self Test',
  GIT_COMMITTER_EMAIL: 'self-test@example.invalid'
}

const FILES = {
  'package.json': '{ "name": "shop", "private": true, "type": "module", "main": "src/index.ts" }\n',
  'tsconfig.json': '{ "compilerOptions": { "strict": true, "module": "nodenext", "target": "es2022", "noEmit": true, "allowImportingTsExtensions": true }, "include": ["src", "test"] }\n',
  'README.md': '# shop\n\nCall `linePrice(line)` for a line\'s price.\n',
  'src/index.ts': "export { Cart } from './cart.ts'\nexport { type Line, linePrice, describe } from './pricing.ts'\n",
  'src/cart.ts': `import { type Line, linePrice } from './pricing.ts'

export class Cart {
  private lines: Line[] = []
  private member = false

  add(line: Line): void {
    this.lines.push(line)
  }

  total(): number {
    let sum = 0
    for (const line of this.lines) {
      if (line.quantity > 0) {
        if (this.member && line.price > 10) {
          sum += linePrice(line) * 0.9
        } else {
          sum += linePrice(line)
        }
      }
    }
    return sum
  }

  label = (prefix: string, suffix: string): string => \`\${prefix}\${this.lines.length}\${suffix}\`
}
`,
  'src/pricing.ts': `import type { Cart } from './cart.ts'

export interface Line {
  readonly price: number
  readonly quantity: number
}

export function linePrice(line: Line): number {
  return line.price * line.quantity
}

export function describe(cart: Cart): string {
  const raw: unknown = cart
  const text = raw as string
  const maybe: string | undefined = text
  return maybe!.toString()
}

export function unusedHelper(value: any): number {
  // @ts-expect-error planted
  const n: number = 'x'
  return value + n
}
`,
  'src/other.ts': 'export function shipping(weight: number): number {\n  const linePrice = 3\n  return weight * linePrice // not the pricing linePrice\n}\n',
  'src/constants.ts': '// Nothing exported here.\nconst unitsPerBox = 12\nconsole.log(unitsPerBox)\n',
  'src/dup-a.ts': dup('normalizeA'),
  'src/dup-b.ts': dup('normalizeB'),
  'test/cart.test.ts': "import { Cart } from '../src/cart.ts'\nexport const made = new Cart()\n"
}

function dup (name) {
  return `export function ${name}(values: number[]): number[] {
  const out: number[] = []
  let total = 0
  for (const v of values) total += Math.abs(v)
  for (const v of values) {
    const scaled = total === 0 ? 0 : Math.abs(v) / total
    out.push(Math.round(scaled * 1000) / 1000)
  }
  return out
}
`
}

function run (script, args) {
  const r = spawnSync(process.execPath, [join(SCRIPTS, script), ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV }, cwd: REPO })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

function git (...args) {
  const r = spawnSync('git', ['-C', REPO, '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV } })
  assert.equal(r.status, 0, r.stderr)
}

function setup () {
  for (const [rel, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(REPO, rel)), { recursive: true })
    writeFileSync(join(REPO, rel), text)
  }
  mkdirSync(OUT, { recursive: true })
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'base')
}

const read = f => JSON.parse(readFileSync(f, 'utf8'))
const entity = (m, kind, id) => m.entities.find(e => e.kind === kind && e.id === id)?.measures

const tests = {
  'references: every binding reference, and the same text kept apart' () {
    const r = run('typescript/references.mjs', ['--symbol', 'linePrice', '--file', 'src/pricing.ts', '--json', join(OUT, 'refs.json'), ...CACHE])
    assert.equal(r.code, 0, r.out)
    const j = read(join(OUT, 'refs.json'))
    assert.deepEqual(j.references.map(x => `${x.file}:${x.line}:${x.kind}`), [
      'src/cart.ts:1:import', 'src/cart.ts:16:read', 'src/cart.ts:18:read', 'src/index.ts:2:export', 'src/pricing.ts:8:definition'
    ])
    assert.deepEqual(j.textOnly.map(x => `${x.file}:${x.line}:${x.col}`), ['README.md:3:7', 'src/other.ts:2:9', 'src/other.ts:3:19', 'src/other.ts:3:48'])
  },
  'references: an ambiguous name is refused, and a missing one fails' () {
    const amb = run('typescript/references.mjs', ['--symbol', 'linePrice', ...CACHE])
    assert.equal(amb.code, 2, amb.out)
    assert.match(amb.out, /declared 2 times/)
    const missing = run('typescript/references.mjs', ['--symbol', 'notDeclaredAnywhere', ...CACHE])
    assert.equal(missing.code, 1, missing.out)
    assert.match(missing.out, /nothing is safe to rename/)
  },
  'references: exports without a consumer, and a module that exports nothing' () {
    const r = run('typescript/references.mjs', ['--exports', 'src/pricing.ts', '--json', join(OUT, 'exports.json'), ...CACHE])
    assert.equal(r.code, 0, r.out)
    const j = read(join(OUT, 'exports.json'))
    assert.deepEqual(j.noConsumer, ['unusedHelper'])
    assert.deepEqual(j.exports.find(e => e.name === 'linePrice').consumers, ['src/cart.ts', 'src/index.ts'])
    const none = run('typescript/references.mjs', ['--exports', 'src/constants.ts', ...CACHE])
    assert.equal(none.code, 1, none.out)
    assert.match(none.out, /exports nothing/)
  },
  'measure: pinned values per function, file, and module, and each list' () {
    const r = run('typescript/measure.mjs', ['--out', join(OUT, 'base.json'), ...CACHE])
    assert.equal(r.code, 0, r.out)
    const m = read(join(OUT, 'base.json'))
    assert.deepEqual(m.errors, [])
    assert.deepEqual(entity(m, 'function', 'src/cart.ts#Cart.total'), { cyclomatic: 5, cognitive: 8, depth: 3, params: 0, statements: 7, lines: 13 })
    assert.deepEqual(entity(m, 'function', 'src/cart.ts#Cart.label'), { cyclomatic: 1, cognitive: 0, depth: 0, params: 2, statements: 0, lines: 1 })
    assert.deepEqual(entity(m, 'file', 'src/pricing.ts'), { casts: 1, nonNull: 1, anyType: 1, tsDirectives: 1, lintDirectives: 0, exports: 4, functions: 3, duplicatedLines: 0 })
    assert.deepEqual(entity(m, 'module', 'src/cart.ts'), { importsOut: 1, importsIn: 2, instability: 0.333, inCycle: 1 })
    assert.deepEqual(m.lists.cycles, ['src/cart.ts → src/pricing.ts → src/cart.ts'])
    assert.deepEqual(m.lists.unusedExports, ['src/pricing.ts#unusedHelper'])
    assert.deepEqual(m.lists.duplicates, ['src/dup-a.ts:1-10 = src/dup-b.ts:1-10'])
    assert.ok(!m.measuredFiles.includes('test/cart.test.ts'), 'tests are left out by default')
  },
  'measure: a planted rise shows in the delta, and --ref measures the base untouched' () {
    const cart = join(REPO, 'src/cart.ts')
    writeFileSync(cart, readFileSync(cart, 'utf8').replace('if (line.quantity > 0) {', 'if (line.quantity > 0) {\n        if (line.price < 0) throw new Error(\'negative price\')'))
    try {
      const after = run('typescript/measure.mjs', ['--out', join(OUT, 'after.json'), ...CACHE])
      assert.equal(after.code, 0, after.out)
      const base = run('typescript/measure.mjs', ['--ref', 'HEAD', '--out', join(OUT, 'head.json'), ...CACHE])
      assert.equal(base.code, 0, base.out)
      assert.deepEqual(entity(read(join(OUT, 'head.json')), 'function', 'src/cart.ts#Cart.total'), { cyclomatic: 5, cognitive: 8, depth: 3, params: 0, statements: 7, lines: 13 })
      const d = run('compare-metrics.mjs', [join(OUT, 'head.json'), join(OUT, 'after.json'), '--fail-on-rise'])
      assert.equal(d.code, 1, d.out)
      assert.match(d.out, /function `src\/cart\.ts#Cart\.total` cognitive: 8 → 11/)
    } finally {
      git('checkout', '--', 'src/cart.ts')
    }
  },
  'measure: nothing to measure fails, and output inside the repository is refused' () {
    const none = run('typescript/measure.mjs', ['--out', join(OUT, 'none.json'), 'README.md', ...CACHE])
    assert.equal(none.code, 1, none.out)
    assert.match(none.out, /no source files/)
    const inside = run('typescript/measure.mjs', ['--out', join(REPO, 'metrics.json'), ...CACHE])
    assert.equal(inside.code, 2, inside.out)
    assert.match(inside.out, /inside the repository/)
  }
}

setup()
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
