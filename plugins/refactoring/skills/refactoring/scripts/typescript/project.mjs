// What measure.mjs and references.mjs share: the repository root, its source files, and what counts as a test.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
export const DECLARATION = /\.d\.(ts|mts|cts)$|\.d\.[^.]+\.ts$/
export const TEST = /(^|\/)(__tests__|__mocks__|tests?|specs?)\/|[._-](test|spec|bench)s?\.[^/]+$|_test\.[^/]+$/
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.turbo', '.cache'])

export function git (cwd, args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return r.status === 0 ? r.stdout : null
}

export function repoRoot (dir) {
  return git(dir, ['rev-parse', '--show-toplevel'])?.trim() ?? resolve(dir)
}

export function inside (path, dir) {
  const rel = relative(resolve(dir), resolve(path))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function toPosix (p) {
  return p.split(sep).join('/')
}

function walk (root, dir, out) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(root, join(dir, entry.name), out)
    } else if (entry.isFile()) {
      out.push(toPosix(join(dir, entry.name)))
    }
  }
  return out
}

// Every file in the tree: git's list where there is one (tracked plus untracked, not ignored), else a walk.
export function allFiles (root) {
  const listed = git(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
  const files = listed === null ? walk(root, '', []) : listed.split('\0').filter(Boolean)
  return files.filter(f => existsSync(join(root, f)) && !f.split('/').some(part => SKIP_DIRS.has(part)))
}

// Source files to measure: all of them, or those under the given paths; tests and declaration files left
// out unless asked for.
export function sourceFiles (root, { paths = [], includeTests = false } = {}) {
  const wanted = paths.map(p => toPosix(relative(root, resolve(root, p))))
  for (const w of wanted) {
    if (w.startsWith('..')) throw new Error(`${w} is outside ${root}`)
    if (!existsSync(join(root, w))) throw new Error(`${w} does not exist under ${root}`)
  }
  const under = f => wanted.length === 0 || wanted.some(w => w === '' || f === w || f.startsWith(`${w}/`))
  return allFiles(root)
    .filter(f => SOURCE.test(f) && !DECLARATION.test(f) && (includeTests || !TEST.test(f)) && under(f))
    .filter(f => statSync(join(root, f)).size < 2 * 1024 * 1024)
    .sort()
}
