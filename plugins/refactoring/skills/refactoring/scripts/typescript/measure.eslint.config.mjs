// The measurement config. measure.mjs loads it with the pinned parser and sonarjs plugin from the tool cache
// and never reads the repository's own ESLint config. Every threshold is zero, so every function reports its
// value; these are measurements, not a lint gate. Inline eslint-disable comments are ignored, so nothing in
// the repository can hide a function from the count.

const FUNCTION = 'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression'
const OWNERS = new Set(['MethodDefinition', 'PropertyDefinition', 'Property', 'TSAbstractMethodDefinition'])

function keyName (key, computed) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'PrivateIdentifier') return `#${key.name}`
  if (key.type === 'Literal') return String(key.value)
  return '[computed]'
}

function className (node) {
  return node?.id?.name ?? '<class>'
}

function memberText (node) {
  if (node.type === 'Identifier') return node.name
  if (node.type === 'MemberExpression') return `${memberText(node.object)}.${keyName(node.property, node.computed)}`
  if (node.type === 'ThisExpression') return 'this'
  return '<expression>'
}

function ownName (node) {
  const p = node.parent
  if (node.type === 'FunctionDeclaration') return node.id?.name ?? 'default'
  if (p.type === 'MethodDefinition' || p.type === 'TSAbstractMethodDefinition') {
    const cls = className(p.parent.parent)
    if (p.kind === 'constructor') return `${cls}.constructor`
    return `${cls}.${p.kind === 'get' || p.kind === 'set' ? `${p.kind} ` : ''}${p.static ? 'static ' : ''}${keyName(p.key, p.computed)}`
  }
  if (p.type === 'PropertyDefinition') return `${className(p.parent.parent)}.${p.static ? 'static ' : ''}${keyName(p.key, p.computed)}`
  if (p.type === 'Property') return keyName(p.key, p.computed)
  if (p.type === 'VariableDeclarator' && p.id.type === 'Identifier') return p.id.name
  if (p.type === 'AssignmentExpression') return memberText(p.left)
  if (node.id?.name) return node.id.name
  if (p.type === 'ExportDefaultDeclaration') return 'default'
  return '<anonymous>'
}

// The span a function's reports can start in: a method's or a field's key comes before the function node.
function span (node) {
  const p = node.parent
  return OWNERS.has(p.type) && p.value === node ? { start: p.loc.start, end: node.loc.end } : node.loc
}

function declaredNames (d) {
  if (d.type === 'VariableDeclaration') return d.declarations.length
  return 1
}

function isConstAssertion (t) {
  return t.type === 'TSTypeReference' && t.typeName.type === 'Identifier' && t.typeName.name === 'const'
}

export const plugin = {
  meta: { name: 'refactoring-measure' },
  rules: {
    // One report per function, carrying its qualified name and span, so measure.mjs can attribute every other
    // report to the innermost function that contains it.
    functions: {
      meta: { type: 'suggestion', schema: [], messages: { fn: '{{json}}' } },
      create (context) {
        return {
          [FUNCTION] (node) {
            const outer = context.sourceCode.getAncestors(node).filter(a => a.type === 'FunctionDeclaration' || a.type === 'FunctionExpression' || a.type === 'ArrowFunctionExpression')
            const name = [...outer.map(ownName), ownName(node)].join('/')
            const s = span(node)
            context.report({ node, loc: s, messageId: 'fn', data: { json: JSON.stringify({ name, start: [s.start.line, s.start.column], end: [s.end.line, s.end.column] }) } })
          }
        }
      }
    },
    // One report per file: type assertions, non-null assertions, any, compiler directives, lint directives, and
    // the number of exported names.
    escapes: {
      meta: { type: 'suggestion', schema: [], messages: { counts: '{{json}}' } },
      create (context) {
        const c = { casts: 0, nonNull: 0, anyType: 0, tsDirectives: 0, lintDirectives: 0, exports: 0 }
        return {
          TSAsExpression (node) { if (!isConstAssertion(node.typeAnnotation)) c.casts++ },
          TSTypeAssertion (node) { if (!isConstAssertion(node.typeAnnotation)) c.casts++ },
          TSNonNullExpression () { c.nonNull++ },
          TSAnyKeyword () { c.anyType++ },
          ExportNamedDeclaration (node) { c.exports += node.declaration ? declaredNames(node.declaration) : node.specifiers.length },
          ExportDefaultDeclaration () { c.exports++ },
          ExportAllDeclaration () { c.exports++ },
          'Program:exit' (node) {
            for (const comment of context.sourceCode.getAllComments()) {
              if (/@ts-(expect-error|ignore|nocheck)\b/.test(comment.value)) c.tsDirectives++
              if (/^\s*eslint-disable(-next-line|-line)?\b/.test(comment.value)) c.lintDirectives++
            }
            context.report({ node, loc: { line: 1, column: 0 }, messageId: 'counts', data: { json: JSON.stringify(c) } })
          }
        }
      }
    }
  }
}

// Each rule and the measure its message carries. The patterns are pinned by the self-test.
export const MEASURES = {
  complexity: { measure: 'cyclomatic', pattern: /complexity of (\d+)\./ },
  'sonarjs/cognitive-complexity': { measure: 'cognitive', pattern: /Complexity from (\d+) to/ },
  'max-depth': { measure: 'depth', pattern: /too deeply \((\d+)\)/, max: true },
  'max-params': { measure: 'params', pattern: /too many parameters \((\d+)\)/ },
  'max-statements': { measure: 'statements', pattern: /too many statements \((\d+)\)/ },
  'max-lines-per-function': { measure: 'lines', pattern: /too many lines \((\d+)\)/ }
}

export default function measureConfig ({ parser, sonarjs }) {
  return [{
    files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    languageOptions: { parser, parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } } },
    linterOptions: { noInlineConfig: true },
    plugins: { sonarjs, 'refactoring': plugin },
    rules: {
      complexity: ['warn', { max: 0 }],
      'max-depth': ['warn', { max: 0 }],
      'max-params': ['warn', { max: 0 }],
      'max-statements': ['warn', { max: 0 }],
      'max-lines-per-function': ['warn', { max: 0, skipBlankLines: true, skipComments: true }],
      'sonarjs/cognitive-complexity': ['warn', 0],
      'refactoring/functions': 'warn',
      'refactoring/escapes': 'warn'
    }
  }]
}
