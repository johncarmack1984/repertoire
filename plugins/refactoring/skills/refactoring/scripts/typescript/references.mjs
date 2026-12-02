#!/usr/bin/env node
// Every reference to a symbol, found through the TypeScript language service, for hosts without a language
// server. Also lists the same text where it is not that binding (another symbol of the same name, a string, a
// comment, a doc), and, with --exports, each export of a module and the files that consume it.
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { allFiles, inside, repoRoot, SOURCE, TEST, toPosix } from './project.mjs'
import { ensureTools, toolRequire } from './setup.mjs'
import { plural, writeJson } from '../lib.mjs'

const HELP = `usage: references.mjs --symbol NAME [--file PATH] [--line N] [--root DIR] [--project TSCONFIG] [--json FILE]
       references.mjs --exports PATH [--root DIR] [--project TSCONFIG] [--json FILE]

--symbol lists every reference to the binding named NAME, declared in --file (on --line when the file
declares that name more than once), and then every other occurrence of the same text in the tree's files,
which a rename by binding must leave alone. Without --file, the name must be declared exactly once.

--exports lists each export of the module at PATH with the files outside it that use it, test files
counted apart. An export with no consumer outside its file is marked.

Uses the repository's own TypeScript when it has the compiler API, else the pinned copy (--cache DIR).
Exits 0 when the symbol or module is found, 1 when it is not or the module exports nothing, 2 on bad input
or an ambiguous name.`

function fail (message, code = 1) {
  process.stderr.write(`references: ${message}\n`)
  process.exit(code)
}

function loadTypeScript (root, cache) {
  try {
    const path = createRequire(join(root, 'package.json')).resolve('typescript')
    const ts = createRequire(path)(path)
    if (typeof ts.createLanguageService === 'function') return { ts, source: 'repository' }
  } catch {
    // No usable copy in the repository; the pinned one follows.
  }
  return { ts: toolRequire(ensureTools({ root: cache }))('typescript'), source: 'pinned' }
}

function project (ts, root, tsconfig) {
  const configPath = tsconfig ? resolve(root, tsconfig) : ts.findConfigFile(root, ts.sys.fileExists, 'tsconfig.json')
  if (configPath && inside(configPath, root)) {
    const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: d => fail(ts.flattenDiagnosticMessageText(d.messageText, '\n'), 2)
    })
    if (parsed?.fileNames.length) return { fileNames: parsed.fileNames, options: parsed.options, config: toPosix(relative(root, configPath)) }
  }
  const fileNames = allFiles(root).filter(f => SOURCE.test(f)).map(f => join(root, f))
  return { fileNames, options: { allowJs: true, checkJs: false, jsx: ts.JsxEmit.Preserve, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022, allowImportingTsExtensions: true, noEmit: true }, config: null }
}

function service (ts, root, fileNames, options) {
  const host = {
    getScriptFileNames: () => fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: f => (ts.sys.fileExists(f) ? ts.ScriptSnapshot.fromString(ts.sys.readFile(f)) : undefined),
    getCurrentDirectory: () => root,
    getCompilationSettings: () => options,
    getDefaultLibFileName: o => ts.getDefaultLibFilePath(o),
    fileExists: ts.sys.fileExists,
    readFile: ts.sys.readFile,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories
  }
  return ts.createLanguageService(host, ts.createDocumentRegistry())
}

const DECLARES = [
  'isFunctionDeclaration', 'isClassDeclaration', 'isInterfaceDeclaration', 'isTypeAliasDeclaration', 'isEnumDeclaration',
  'isModuleDeclaration', 'isVariableDeclaration', 'isParameter', 'isPropertyDeclaration', 'isPropertySignature',
  'isMethodDeclaration', 'isMethodSignature', 'isGetAccessorDeclaration', 'isSetAccessorDeclaration', 'isEnumMember',
  'isPropertyAssignment', 'isBindingElement', 'isFunctionExpression', 'isClassExpression', 'isTypeParameterDeclaration'
]

function declarationNames (ts, sf, name) {
  const found = []
  const visit = n => {
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) {
      const p = n.parent
      if (n.text === name && p && p.name === n && DECLARES.some(is => ts[is](p))) {
        const { line, character } = sf.getLineAndCharacterOfPosition(n.getStart(sf))
        found.push({ file: sf.fileName, pos: n.getStart(sf), line: line + 1, col: character + 1, kind: ts.SyntaxKind[p.kind] })
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

function classify (ts, sf, pos, entry) {
  if (entry.isDefinition) return 'definition'
  let n = findToken(ts, sf, pos)
  while (n) {
    if (ts.isImportDeclaration(n) || ts.isImportEqualsDeclaration(n)) return 'import'
    if (ts.isExportDeclaration(n) || ts.isExportAssignment(n)) return 'export'
    if (ts.isStatement(n) || ts.isClassElement(n)) break
    n = n.parent
  }
  return entry.isWriteAccess ? 'write' : 'read'
}

function findToken (ts, sf, pos) {
  let found = sf
  const visit = n => {
    if (pos >= n.getStart(sf) && pos < n.getEnd()) {
      found = n
      ts.forEachChild(n, visit)
    }
  }
  ts.forEachChild(sf, visit)
  return found
}

function lineText (text, offset) {
  const start = text.lastIndexOf('\n', offset - 1) + 1
  const end = text.indexOf('\n', offset)
  return text.slice(start, end === -1 ? undefined : end).trim()
}

function where (root, file, text, offset) {
  const before = text.slice(0, offset)
  const line = before.split('\n').length
  const col = offset - before.lastIndexOf('\n')
  return { file: toPosix(relative(root, file)), line, col, text: lineText(text, offset) }
}

function references (ts, ls, root, decl) {
  const groups = ls.findReferences(decl.file, decl.pos) ?? []
  const seen = new Set()
  const out = []
  for (const g of groups) {
    for (const r of g.references) {
      const key = `${r.fileName}:${r.textSpan.start}`
      if (seen.has(key)) continue
      seen.add(key)
      const sf = ls.getProgram().getSourceFile(r.fileName)
      out.push({ ...where(root, r.fileName, sf.text, r.textSpan.start), offset: r.textSpan.start, abs: r.fileName, kind: classify(ts, sf, r.textSpan.start, r) })
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.offset - b.offset)
}

function textOnly (root, name, refs) {
  const at = new Set(refs.map(r => `${r.file}:${r.offset}`))
  const re = new RegExp(`(?<![\\w$#])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`, 'g')
  const out = []
  for (const f of allFiles(root)) {
    let text
    try {
      if (statSync(join(root, f)).size > 2 * 1024 * 1024) continue
      text = readFileSync(join(root, f), 'utf8')
    } catch {
      continue
    }
    if (text.includes('\0')) continue
    for (const m of text.matchAll(re)) {
      if (!at.has(`${f}:${m.index}`)) out.push(where(root, join(root, f), text, m.index))
    }
  }
  return out
}

function show (r) {
  return `${r.file}:${r.line}:${r.col}`.padEnd(36) + ` ${(r.kind ?? '').padEnd(10)} ${r.text}`
}

function symbolMode (ts, ls, program, root, values) {
  const name = values.symbol
  let candidates = []
  if (values.file) {
    const abs = resolve(root, values.file)
    const sf = program.getSourceFile(abs)
    if (!sf) fail(`${values.file} is not in the project${values.project ? ` (${values.project})` : ''}`, 2)
    candidates = declarationNames(ts, sf, name)
    if (candidates.length === 0) {
      const re = new RegExp(`(?<![\\w$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`)
      const m = re.exec(sf.text)
      if (m) candidates = [{ file: abs, pos: m.index, ...where(root, abs, sf.text, m.index), kind: 'use' }]
    }
  } else {
    for (const sf of program.getSourceFiles()) {
      if (sf.isDeclarationFile || !inside(sf.fileName, root) || sf.fileName.includes('/node_modules/')) continue
      candidates.push(...declarationNames(ts, sf, name))
    }
  }
  if (values.line) candidates = candidates.filter(c => c.line === Number(values.line))
  if (candidates.length === 0) fail(`no declaration of ${name}${values.file ? ` in ${values.file}` : ' in the project'}${values.line ? ` on line ${values.line}` : ''}: nothing to list, so nothing is safe to rename`)
  if (candidates.length > 1) {
    process.stderr.write(`${name} is declared ${candidates.length} times; pass --file and --line to pick one:\n`)
    for (const c of candidates) process.stderr.write(`  ${toPosix(relative(root, c.file))}:${c.line}:${c.col} ${c.kind}\n`)
    process.exit(2)
  }
  const decl = candidates[0]
  const refs = references(ts, ls, root, decl)
  const others = textOnly(root, name, refs)
  const files = new Set(refs.map(r => r.file))
  process.stdout.write(`${name}: ${refs.length} references in ${files.size} files (declared ${toPosix(relative(root, decl.file))}:${decl.line})\n`)
  for (const r of refs) process.stdout.write(`  ${show(r)}\n`)
  process.stdout.write(`\nsame text, not this binding: ${others.length}${others.length ? ' (leave these as they are)' : ''}\n`)
  for (const o of others) process.stdout.write(`  ${show(o)}\n`)
  return { mode: 'symbol', symbol: name, declaration: { file: toPosix(relative(root, decl.file)), line: decl.line, col: decl.col }, references: refs.map(({ abs, offset, ...r }) => r), textOnly: others, counts: { references: refs.length, files: files.size, textOnly: others.length } }
}

function exportsMode (ts, ls, program, root, values) {
  const abs = resolve(root, values.exports)
  const sf = program.getSourceFile(abs)
  if (!sf) fail(`${values.exports} is not in the project`, 2)
  const checker = program.getTypeChecker()
  const moduleSymbol = checker.getSymbolAtLocation(sf)
  const exported = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : []
  if (exported.length === 0) fail(`${values.exports} exports nothing: a check over zero exports proves nothing`)
  const rel = toPosix(relative(root, abs))
  const rows = []
  for (const sym of exported) {
    const decl = sym.declarations?.find(d => d.getSourceFile() === sf) ?? sym.declarations?.[0]
    const nameNode = decl?.name ?? decl
    if (!nameNode) continue
    const pos = nameNode.getStart(nameNode.getSourceFile())
    const refs = references(ts, ls, root, { file: nameNode.getSourceFile().fileName, pos })
    const outside = [...new Set(refs.filter(r => r.file !== rel && !r.file.includes('node_modules/')).map(r => r.file))]
    const tests = outside.filter(f => TEST.test(f))
    const consumers = outside.filter(f => !TEST.test(f))
    rows.push({ name: sym.getName(), consumers, tests, none: outside.length === 0 })
  }
  process.stdout.write(`${rel}: ${rows.length} exports\n`)
  for (const r of rows) {
    const label = r.none ? 'NO CONSUMER outside this file' : `${plural(r.consumers.length, 'file')}${r.tests.length ? `, ${plural(r.tests.length, 'test file')}` : ''}`
    process.stdout.write(`  ${r.name.padEnd(28)} ${label}${r.consumers.length ? `: ${r.consumers.join(', ')}` : ''}\n`)
  }
  const none = rows.filter(r => r.none).map(r => r.name)
  const testOnly = rows.filter(r => !r.none && r.consumers.length === 0).map(r => r.name)
  if (none.length) process.stdout.write(`\nexports with no consumer: ${none.join(', ')}\n`)
  if (testOnly.length) process.stdout.write(`exports only tests use: ${testOnly.join(', ')}\n`)
  return { mode: 'exports', module: rel, exports: rows, noConsumer: none, testOnly }
}

function main () {
  let parsed
  try {
    parsed = parseArgs({ options: { symbol: { type: 'string' }, file: { type: 'string' }, line: { type: 'string' }, exports: { type: 'string' }, root: { type: 'string' }, project: { type: 'string' }, cache: { type: 'string' }, json: { type: 'string' }, help: { type: 'boolean', short: 'h' } } })
  } catch (err) {
    fail(`${err.message}\n\n${HELP}`, 2)
  }
  const { values } = parsed
  if (values.help) {
    process.stdout.write(`${HELP}\n`)
    return
  }
  if (Boolean(values.symbol) === Boolean(values.exports)) fail(`give --symbol or --exports\n\n${HELP}`, 2)
  const root = repoRoot(values.root ?? process.cwd())
  const { ts, source } = loadTypeScript(root, values.cache)
  const { fileNames, options, config } = project(ts, root, values.project)
  const ls = service(ts, root, fileNames, options)
  const program = ls.getProgram()
  process.stdout.write(`TypeScript ${ts.version} (${source}), ${config ?? 'no tsconfig: every source file'}, ${fileNames.length} files\n`)
  const result = values.symbol ? symbolMode(ts, ls, program, root, values) : exportsMode(ts, ls, program, root, values)
  if (values.json) writeJson(values.json, { schema: 'refactoring/references@1', typescript: { version: ts.version, source }, ...result })
}

main()
