// Helpers shared by the language-neutral scripts. No dependencies beyond Node.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'

export const EXIT = { ok: 0, failed: 1, usage: 2, partly: 3 }

export function usage (help, message) {
  if (message) process.stderr.write(`${message}\n\n`)
  process.stderr.write(`${help}\n`)
  process.exit(EXIT.usage)
}

export function cli (help, options, argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${help}\n`)
    process.exit(EXIT.ok)
  }
  try {
    return parseArgs({ args: argv, options, allowPositionals: true, strict: true })
  } catch (err) {
    return usage(help, err.message)
  }
}

export function readText (path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (err) {
    process.stderr.write(`cannot read ${path}: ${err.message}\n`)
    process.exit(EXIT.usage)
  }
}

export function readJson (path) {
  const text = readText(path)
  try {
    return JSON.parse(text)
  } catch (err) {
    process.stderr.write(`${path} is not JSON: ${err.message}\n`)
    process.exit(EXIT.usage)
  }
}

export function writeJson (path, value) {
  mkdirSync(dirname(resolve(path)), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

export function writeText (path, text) {
  mkdirSync(dirname(resolve(path)), { recursive: true })
  writeFileSync(path, text)
}

// A record is one check's result, read later by verdict.mjs. `items` counts what the check inspected;
// a check over zero items is never ok.
export function writeRecord (path, { check, ok, items, summary, details = {} }) {
  if (!path) return
  writeJson(path, { schema: 'refactoring/record@1', check, ok: ok && items > 0, items, summary, details })
}

export function plural (n, word, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`
}
