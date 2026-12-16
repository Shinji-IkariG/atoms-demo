import type { AnyNode, Program } from 'acorn'
import type { Architecture } from '../shared/intent.ts'
import { parse } from 'acorn'
import { parseFragment } from 'parse5'
import type { DefaultTreeAdapterMap } from 'parse5'
import type { SourceFiles } from '../shared/contracts.ts'
import { ApiError } from './problem.ts'

function invalid(message: string): never { throw new ApiError(422, 'INVALID_CODE', message) }
const blocked = new Set(['script', 'style', 'meta', 'link', 'base', 'object', 'iframe', 'frame', 'embed', 'portal', 'applet', 'foreignobject'])

// Reject common mistakes early. The actual isolation boundary is the opaque, CSP-constrained iframe.
export function validateFiles(files: SourceFiles, architecture?: Architecture) {
  if (!files.html.trim() && !files.js.trim()) invalid('页面缺少内容，请补充 HTML 或 JavaScript。')
  if (/<\/?(?:html|head|body)\b/i.test(files.html)) invalid('HTML 只需要 body 内的内容，请移除整页标签。')
  if (/<\/style\s*>|@import\b|url\(\s*["']?\s*(?:https?:|\/\/)/i.test(files.css)) invalid('样式不能加载外部资源或包含 style 标签。')
  const stack: DefaultTreeAdapterMap['node'][] = [parseFragment(files.html)]
  while (stack.length) {
    const node = stack.pop()!
    if ('childNodes' in node) stack.push(...node.childNodes)
    if ('content' in node) stack.push(node.content)
    if (!('tagName' in node)) continue
    if (blocked.has(node.tagName.toLowerCase())) invalid('请移除 HTML 中的脚本、样式标签或外部嵌入内容。')
    for (const attr of node.attrs) {
      if (/^on/i.test(attr.name) || attr.name === 'srcdoc') invalid('请在 JavaScript 文件中使用 addEventListener 绑定事件。')
      if (['href', 'src', 'srcset', 'xlink:href', 'action', 'formaction', 'poster', 'target', 'ping'].includes(attr.name) &&
          attr.value.trim() && !/^(?:#|data:image\/|data:audio\/|data:video\/)/i.test(attr.value.trim())) {
        invalid('应用使用了外部链接或资源，请改用内嵌内容。')
      }
    }
  }
  let program: Program
  try {
    program = parse(files.js, { ecmaVersion: 'latest', sourceType: 'script' })
  } catch (error) {
    const line = (error as { loc?: { line?: number } }).loc?.line
    invalid('JavaScript' + (line ? ' 第 ' + line + ' 行' : '') + '存在语法错误，请检查代码。')
  }
  if (!architecture) return
  const callsAI = callsGenerate(program)
  if (architecture.ai && !callsAI) invalid('方案需要运行时文字生成，但代码中未找到 window.appAI.generate 调用。请重新生成。')
  if (!architecture.ai && callsAI) invalid('方案未启用运行时文字生成，但代码调用了 window.appAI.generate。请确认方案后重新生成。')
}

type Binding = 'window' | 'appAI' | 'generate' | null
type Scope = Record<string, Binding>

function property(key: AnyNode, computed: boolean) {
  if (!computed && key.type === 'Identifier') return key.name
  if (key.type === 'Literal') return key.value
}

function member(base: Binding, key: unknown): Binding {
  if (base === 'window' && key === 'appAI') return 'appAI'
  if (base === 'appAI' && key === 'generate') return 'generate'
  return null
}

function resolve(node: AnyNode, scope: Scope, depth = 0): Binding {
  if (node.type === 'Identifier') return scope[node.name] ?? null
  if (depth > 4) return null
  if (node.type === 'ChainExpression') return resolve(node.expression, scope, depth + 1)
  if (node.type === 'MemberExpression') {
    return member(resolve(node.object, scope, depth + 1), property(node.property, node.computed))
  }
  return null
}

// Syntactic evidence only. Follow simple const aliases in source order, without
// inferring control flow, reassignment, or whether a handler actually works.
function callsGenerate(program: Program) {
  // Inherit bindings without copying the entire enclosing scope for every block.
  const globals: Scope = Object.create(null)
  globals.window = 'window'
  globals.appAI = 'appAI'
  const stack: { node: AnyNode, scope: Scope }[] = [{ node: program, scope: globals }]
  while (stack.length) {
    let { node, scope } = stack.pop()!
    if (node.type === 'CallExpression' && resolve(node.callee, scope) === 'generate') return true
    if (node.type === 'BlockStatement') scope = Object.create(scope)
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      scope = Object.create(scope)
      for (const param of node.params) if (param.type === 'Identifier') scope[param.name] = null
    }
    if (node.type === 'VariableDeclaration') {
      for (const { id, init } of node.declarations) {
        const value = node.kind === 'const' && init ? resolve(init, scope) : null
        if (id.type === 'Identifier') scope[id.name] = value
        if (id.type === 'ObjectPattern') {
          for (const prop of id.properties) {
            if (prop.type === 'Property' && prop.value.type === 'Identifier') {
              scope[prop.value.name] = member(value, property(prop.key, prop.computed))
            }
          }
        }
      }
    }
    // Visit child nodes in source order without recursing through deep expressions.
    for (const value of Object.values(node).reverse()) {
      const children = Array.isArray(value) ? value : [value]
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i]
        if (typeof child?.type === 'string') stack.push({ node: child, scope })
      }
    }
  }
  return false
}
