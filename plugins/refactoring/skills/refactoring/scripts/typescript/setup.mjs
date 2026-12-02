#!/usr/bin/env node
// Installs the pinned tools in package-lock.json into a cache outside any repository, once per lockfile,
// and tells the other scripts where they are. Nothing here writes to the repository being refactored.
//
//   node setup.mjs [--cache DIR]           install if needed, then print the tools directory
//   node setup.mjs [--cache DIR] --check   print the tools directory if installed, exit 1 if not
//
// The cache is --cache, else $REFACTORING_CACHE, else $XDG_CACHE_HOME/repertoire-refactoring, else ~/.cache/repertoire-refactoring.
// npm's own download cache goes inside it too, so removing that one directory removes everything.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const STAMP = '.refactoring-installed'

export function cacheRoot (override) {
  if (override) return resolve(override)
  if (process.env.REFACTORING_CACHE) return resolve(process.env.REFACTORING_CACHE)
  return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'repertoire-refactoring')
}

// Where the package.json and package-lock.json in `from` install: <cache>/<name>-<hash of the lockfile>.
export function lockedDir (from, name, root) {
  const hash = createHash('sha256').update(readFileSync(join(from, 'package-lock.json'))).digest('hex').slice(0, 12)
  return join(cacheRoot(root), `${name}-${hash}`)
}

export function toolsDir (root) {
  return lockedDir(HERE, 'typescript', root)
}

export function installed (dir) {
  return existsSync(join(dir, STAMP))
}

// Installs the package.json and package-lock.json in `from` once, exactly as locked, and returns the directory.
export function installLocked ({ from, name, root, log = msg => process.stderr.write(`${msg}\n`) }) {
  const dir = lockedDir(from, name, root)
  if (installed(dir)) return dir
  const staging = `${dir}.partial-${process.pid}`
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  copyFileSync(join(from, 'package.json'), join(staging, 'package.json'))
  copyFileSync(join(from, 'package-lock.json'), join(staging, 'package-lock.json'))
  log(`refactoring: installing ${name} into ${dir} (once per lockfile)`)
  const npm = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--update-notifier=false', '--loglevel=error', '--cache', join(cacheRoot(root), 'npm-cache')], {
    cwd: staging, stdio: ['ignore', 'inherit', 'inherit'], shell: process.platform === 'win32'
  })
  if (npm.status !== 0) {
    rmSync(staging, { recursive: true, force: true })
    throw new Error(`npm ci failed (exit ${npm.status}). The first run needs the npm registry; afterwards ${dir} is used offline. Point --cache or REFACTORING_CACHE at an installed copy.`)
  }
  writeFileSync(join(staging, STAMP), `${new Date().toISOString()}\n`)
  rmSync(dir, { recursive: true, force: true })
  renameSync(staging, dir)
  return dir
}

export function ensureTools ({ root, log } = {}) {
  return installLocked({ from: HERE, name: 'typescript', root, log })
}

// A require() rooted in the tools directory, so toolRequire(dir)('eslint') loads the pinned copy.
export function toolRequire (dir) {
  return createRequire(join(dir, 'package.json'))
}

// Read straight from the flat install: some packages do not export their package.json.
function manifest (dir, pkg) {
  return JSON.parse(readFileSync(join(dir, 'node_modules', pkg, 'package.json'), 'utf8'))
}

// The path of a package's bin script inside the tools directory, run with `node <path>`.
export function toolBin (dir, pkg, bin = pkg) {
  const m = manifest(dir, pkg)
  const rel = typeof m.bin === 'string' ? m.bin : m.bin?.[bin]
  if (!rel) throw new Error(`${pkg} has no bin named ${bin}`)
  return join(dir, 'node_modules', pkg, rel)
}

export function toolVersion (dir, pkg) {
  return manifest(dir, pkg).version
}

// `--cache DIR` from an argument list, for the scripts that call ensureTools.
export function cacheFlag (argv) {
  const i = argv.indexOf('--cache')
  return i >= 0 ? argv[i + 1] : undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const argv = process.argv.slice(2)
  const root = cacheFlag(argv)
  if (argv.includes('--check')) {
    const dir = toolsDir(root)
    if (!installed(dir)) {
      process.stderr.write(`refactoring: tools not installed at ${dir}; run node ${join(HERE, 'setup.mjs')}\n`)
      process.exit(1)
    }
    process.stdout.write(`${dir}\n`)
  } else {
    try {
      process.stdout.write(`${ensureTools({ root })}\n`)
    } catch (err) {
      process.stderr.write(`refactoring: ${err.message}\n`)
      process.exit(1)
    }
  }
}
