#!/usr/bin/env node
// Measures one ref of a TypeScript or JavaScript repository with the pinned tools and writes a metrics file
// (schema refactoring/metrics@1) outside the repository. The repository's files, config, and git state are
// only read.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import measureConfig, { MEASURES } from './measure.eslint.config.mjs'
import { allFiles, git, inside, repoRoot, sourceFiles, toPosix } from './project.mjs'
import { ensureTools, toolBin, toolRequire, toolVersion } from './setup.mjs'
import { writeJson } from '../lib.mjs'

const HELP = `usage: measure.mjs --out FILE [--root DIR] [--ref REF] [--cache DIR] [--include-tests] [PATH...]

Measures the source files of a TypeScript or JavaScript repository and writes a metrics file for
compare-metrics.mjs. Without --ref it measures the working tree as it is; with --ref it measures that
commit, exported to a temporary directory. PATHs limit the files reported (coupling is still computed
over the whole tree). Test files and declaration files are left out unless --include-tests.

  per function  cyclomatic (ESLint complexity), cognitive (sonarjs), depth, params, statements, lines
  per file      casts, nonNull, anyType, tsDirectives, lintDirectives, exports, functions, duplicatedLines
  per module    importsOut, importsIn, instability, inCycle (dependency-cruiser)
  lists         cycles, unusedExports and unusedFiles (knip), duplicates (jscpd)

  --out FILE     where to write the metrics; must be outside the repository
  --root DIR     the repository (default: the git top level of the current directory)
  --ref REF      measure this commit instead of the working tree
  --cache DIR    the tool cache (default: $REFACTORING_CACHE or ~/.cache/repertoire-refactoring)

Exits 0 after writing, 1 when there is nothing to measure or the tools cannot be installed, 2 on bad input.`

function fail (message, code = 1) {
  process.stderr.write(`measure: ${message}\n`)
  process.exit(code)
}

function exportRef (root, ref) {
  const commit = git(root, ['rev-parse', '--verify', `${ref}^{commit}`])?.trim()
  if (!commit) fail(`${ref} is not a commit in ${root}`, 2)
  const dir = mkdtempSync(join(tmpdir(), 'refactoring-measure-'))
  const archive = spawnSync('git', ['-C', root, 'archive', '--format=tar', commit], { maxBuffer: 1024 * 1024 * 1024 })
  if (archive.status !== 0) fail(`git archive ${ref} failed: ${archive.stderr}`)
  const tar = spawnSync('tar', ['-x', '-C', dir], { input: archive.stdout })
  if (tar.status !== 0) fail(`tar failed: ${tar.stderr}`)
  // Packages resolve through the working tree's install, read only.
  if (existsSync(join(root, 'node_modules')) && !existsSync(join(dir, 'node_modules'))) symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir')
  return { dir, commit }
}

const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1])

async function eslintMeasures (tools, root, files) {
  const req = toolRequire(tools)
  const { ESLint } = req('eslint')
  const parser = req('typescript-eslint').parser
  const sonar = req('eslint-plugin-sonarjs')
  const eslint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: measureConfig({ parser, sonarjs: sonar.default ?? sonar }), ignore: false })
  const results = await eslint.lintFiles(files.map(f => join(root, f)))
  const functions = []
  const fileMeasures = new Map()
  const errors = []
  for (const r of results) {
    const file = toPosix(relative(root, r.filePath))
    const fns = []
    const seen = new Map()
    for (const m of r.messages) {
      if (m.fatal) errors.push(`${file}: ${m.message}`)
      if (m.ruleId !== 'refactoring/functions') continue
      const info = JSON.parse(m.message)
      const n = (seen.get(info.name) ?? 0) + 1
      seen.set(info.name, n)
      fns.push({ kind: 'function', id: `${file}#${info.name}${n > 1 ? `#${n}` : ''}`, file, line: info.start[0], start: info.start, end: info.end, measures: { cyclomatic: 1, cognitive: 0, depth: 0, params: 0, statements: 0, lines: 0 } })
    }
    const counts = { casts: 0, nonNull: 0, anyType: 0, tsDirectives: 0, lintDirectives: 0, exports: 0, functions: fns.length, duplicatedLines: 0 }
    for (const m of r.messages) {
      if (m.ruleId === 'refactoring/escapes') Object.assign(counts, JSON.parse(m.message), { functions: fns.length, duplicatedLines: 0 })
      const spec = MEASURES[m.ruleId]
      if (!spec) continue
      if (m.ruleId === 'complexity' && /^Class field initializer/.test(m.message)) continue
      const value = Number(spec.pattern.exec(m.message)?.[1])
      if (!Number.isFinite(value)) {
        errors.push(`${file}:${m.line}: unreadable ${m.ruleId} message: ${m.message}`)
        continue
      }
      const at = [m.line, m.column - 1]
      const owner = fns.filter(f => before(f.start, at) && before(at, f.end)).sort((a, b) => (before(a.start, b.start) ? 1 : -1))[0]
      if (!owner) continue
      owner.measures[spec.measure] = spec.max ? Math.max(owner.measures[spec.measure], value) : value
    }
    for (const f of fns) {
      delete f.start
      delete f.end
      functions.push(f)
    }
    fileMeasures.set(file, counts)
  }
  return { functions, fileMeasures, errors }
}

function node (args, cwd) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
}

function coupling (tools, root, cruised) {
  const args = [toolBin(tools, 'dependency-cruiser', 'depcruise'), '--no-config', '--ts-pre-compilation-deps', '--metrics', '--output-type', 'json']
  if (existsSync(join(root, 'tsconfig.json'))) args.push('--ts-config', 'tsconfig.json')
  const r = node([...args, ...cruised], root)
  if (r.status !== 0) throw new Error(`dependency-cruiser exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`)
  const out = JSON.parse(r.stdout)
  const modules = new Map()
  const cycles = new Set()
  for (const m of out.modules ?? []) {
    const local = (m.dependencies ?? []).filter(d => d.dependencyTypes?.includes('local') && !d.couldNotResolve)
    const circular = local.filter(d => d.circular)
    for (const d of circular) {
      const path = [m.source, ...(d.cycle ?? []).map(c => c.name)]
      if (path[path.length - 1] === m.source) path.pop()
      const i = path.indexOf([...path].sort()[0])
      const ring = [...path.slice(i), ...path.slice(0, i)]
      cycles.add([...ring, ring[0]].join(' → '))
    }
    const importsOut = new Set(local.map(d => d.resolved)).size
    const importsIn = (m.dependents ?? []).length
    modules.set(m.source, { importsOut, importsIn, instability: importsIn + importsOut === 0 ? 0 : Math.round((importsOut / (importsIn + importsOut)) * 1000) / 1000, inCycle: circular.length ? 1 : 0 })
  }
  return { modules, cycles: [...cycles].sort() }
}

function duplication (tools, root, cruised) {
  const out = mkdtempSync(join(tmpdir(), 'refactoring-jscpd-'))
  try {
    const r = node([toolBin(tools, 'jscpd'), '--min-tokens', '50', '--reporters', 'json', '--output', out, '--absolute', '--silent', '--no-tips', ...cruised.map(f => join(root, f))], root)
    if (r.status !== 0) throw new Error(`jscpd exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`)
    const report = JSON.parse(readFileSync(join(out, 'jscpd-report.json'), 'utf8'))
    const lines = new Map()
    const pairs = []
    for (const d of report.duplicates ?? []) {
      const a = toPosix(relative(root, d.firstFile.name))
      const b = toPosix(relative(root, d.secondFile.name))
      lines.set(a, (lines.get(a) ?? 0) + d.lines)
      lines.set(b, (lines.get(b) ?? 0) + d.lines)
      pairs.push(`${a}:${d.firstFile.start}-${d.firstFile.end} = ${b}:${d.secondFile.start}-${d.secondFile.end}`)
    }
    return { lines, pairs: pairs.sort() }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
}

function unused (tools, root) {
  const r = node([toolBin(tools, 'knip'), '--reporter', 'json', '--no-progress', '--no-exit-code', '--directory', root], root)
  if (r.status !== 0) throw new Error(`knip exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`)
  const out = JSON.parse(r.stdout)
  const exportsList = []
  const filesList = []
  for (const issue of out.issues ?? []) {
    for (const e of [...(issue.exports ?? []), ...(issue.types ?? [])]) exportsList.push(`${issue.file}#${e.name}`)
    for (const f of issue.files ?? []) filesList.push(f.name ?? issue.file)
  }
  return { exports: exportsList.sort(), files: filesList.sort() }
}

async function main () {
  let parsed
  try {
    parsed = parseArgs({ options: { out: { type: 'string' }, root: { type: 'string' }, ref: { type: 'string' }, cache: { type: 'string' }, 'include-tests': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }, allowPositionals: true })
  } catch (err) {
    fail(`${err.message}\n\n${HELP}`, 2)
  }
  const { values, positionals } = parsed
  if (values.help) {
    process.stdout.write(`${HELP}\n`)
    return
  }
  if (!values.out) fail(`--out is required\n\n${HELP}`, 2)
  const root = repoRoot(values.root ?? process.cwd())
  const out = resolve(values.out)
  if (inside(out, root)) fail(`--out ${out} is inside the repository; write measurements outside it, for example under ${tmpdir()}`, 2)

  let measured = root
  let commit = git(root, ['rev-parse', 'HEAD'])?.trim() ?? null
  let exported = null
  if (values.ref) {
    exported = exportRef(root, values.ref)
    measured = exported.dir
    commit = exported.commit
  } else if (git(root, ['status', '--porcelain'])?.trim()) {
    commit = `${commit} + working tree`
  }

  try {
    let files
    let cruised
    try {
      files = sourceFiles(measured, { paths: positionals, includeTests: values['include-tests'] })
      cruised = sourceFiles(measured, { includeTests: values['include-tests'] })
    } catch (err) {
      fail(err.message, 2)
    }
    if (files.length === 0) fail(`no source files to measure under ${measured}${positionals.length ? ` (${positionals.join(', ')})` : ''}`)

    let tools
    try {
      tools = ensureTools({ root: values.cache })
    } catch (err) {
      fail(err.message)
    }
    const errors = []
    const { functions, fileMeasures, errors: lintErrors } = await eslintMeasures(tools, measured, files)
    errors.push(...lintErrors)

    const lists = { cycles: [], unusedExports: [], unusedFiles: [], duplicates: [] }
    const wanted = new Set(files)
    let modules = new Map()
    try {
      const c = coupling(tools, measured, cruised)
      modules = c.modules
      lists.cycles = c.cycles.filter(cycle => cycle.split(' → ').some(f => wanted.has(f)))
    } catch (err) {
      errors.push(`coupling: ${err.message}`)
    }
    try {
      const d = duplication(tools, measured, cruised)
      for (const [f, n] of d.lines) if (fileMeasures.has(f)) fileMeasures.get(f).duplicatedLines = n
      lists.duplicates = d.pairs.filter(p => p.split(' = ').some(side => wanted.has(side.replace(/:\d+-\d+$/, ''))))
    } catch (err) {
      errors.push(`duplication: ${err.message}`)
    }
    try {
      const u = unused(tools, measured)
      lists.unusedExports = u.exports.filter(e => wanted.has(e.split('#')[0]))
      lists.unusedFiles = u.files.filter(f => wanted.has(f))
    } catch (err) {
      errors.push(`unused exports: ${err.message}`)
    }

    const entities = [
      ...functions,
      ...[...fileMeasures].map(([file, measures]) => ({ kind: 'file', id: file, file, measures })),
      ...[...modules].filter(([file]) => wanted.has(file)).map(([file, measures]) => ({ kind: 'module', id: file, file, measures }))
    ]
    const tsconfig = existsSync(join(measured, 'tsconfig.json'))
    writeJson(out, {
      schema: 'refactoring/metrics@1',
      layer: 'typescript',
      root,
      ref: values.ref ?? 'working tree',
      commit,
      measuredFiles: files,
      tools: Object.fromEntries(['eslint', 'eslint-plugin-sonarjs', 'typescript-eslint', 'dependency-cruiser', 'jscpd', 'knip'].map(p => [p, toolVersion(tools, p)])),
      config: { eslint: 'measure.eslint.config.mjs', tsconfig, sourceFilesInTree: allFiles(measured).length },
      entities,
      lists,
      errors
    })
    const fnCount = functions.length
    process.stdout.write(`measured ${fnCount} functions in ${files.length} files at ${values.ref ?? 'the working tree'}; wrote ${out}\n`)
    for (const e of errors) process.stdout.write(`not measured: ${e}\n`)
  } finally {
    if (exported) rmSync(exported.dir, { recursive: true, force: true })
  }
}

await main()
