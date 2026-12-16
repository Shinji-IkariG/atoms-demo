import { parse, type AnyNode } from 'acorn'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { validateFiles } from '../server/validate.ts'
import type { Scenario } from '../shared/checks.ts'
import type { SourceFiles } from '../shared/contracts.ts'
import type { Architecture } from '../shared/intent.ts'
import { applyRepair } from './source-repair.ts'

type Scope = Record<string, string | undefined>

// Resolve only static strings and known API paths. Never evaluate expressions.
function resolve(node: AnyNode, scope: Scope, depth = 0): string | undefined {
  if (depth > 6) return
  if (node.type === 'Identifier') return scope[node.name]
  if (node.type === 'Literal' && typeof node.value === 'string') return ':' + node.value
  if (node.type === 'TemplateLiteral' && !node.expressions.length) return ':' + node.quasis[0]!.value.cooked
  if (node.type === 'ChainExpression') return resolve(node.expression, scope, depth + 1)
  if (node.type === 'CallExpression' && node.arguments[0]) {
    const method = resolve(node.callee, scope, depth + 1)
    const arg = resolve(node.arguments[0], scope, depth + 1)
    if (arg?.startsWith(':')) {
      if (method === 'querySelector') return 'element:' + arg.slice(1)
      if (method === 'getElementById' && /^:[\w-]+$/.test(arg)) return 'element:#' + arg.slice(1)
    }
  }
  if (node.type !== 'MemberExpression') return
  const base = resolve(node.object, scope, depth + 1)
  const computed = node.computed ? resolve(node.property, scope, depth + 1) : undefined
  const key = !node.computed && node.property.type === 'Identifier' ? node.property.name :
    computed?.startsWith(':') ? computed.slice(1) : undefined
  if (base === 'window' && key === 'document') return 'document'
  if (base === 'document' && (key === 'querySelector' || key === 'getElementById')) return key
  if (base === 'window' && (key === 'appAI' || key === 'appStore')) return key
  if (base === 'appAI' && key === 'available') return 'available'
  if (base === 'appStore' && (key === 'get' || key === 'set')) return key
}

function propertyName(key: AnyNode, computed: boolean, scope: Scope) {
  if (!computed && key.type === 'Identifier') return key.name
  const value = resolve(key, scope)
  return value?.startsWith(':') ? value.slice(1) : undefined
}

function evidence(js: string) {
  const found = new Set<string>()
  const clicks = new Set<string | undefined>()
  const globals: Scope = Object.assign(Object.create(null), { document:'document', window:'window', appStore:'appStore', appAI:'appAI' })
  const stack: { node: AnyNode, scope: Scope }[] = [
    { node:parse(js, { ecmaVersion:'latest', sourceType:'script' }), scope:globals },
  ]
  while (stack.length) {
    let { node, scope } = stack.pop()!
    if (node.type === 'BlockStatement') scope = Object.create(scope)
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      scope = Object.create(scope)
      for (const param of node.params) if (param.type === 'Identifier') scope[param.name] = undefined
    }
    if (node.type === 'VariableDeclaration') {
      for (const { id, init } of node.declarations) {
        const value = node.kind === 'const' && init ? resolve(init, scope) : undefined
        if (id.type === 'Identifier') scope[id.name] = value
        if (id.type === 'ObjectPattern' && value === 'appStore') {
          for (const prop of id.properties) {
            if (prop.type !== 'Property' || prop.value.type !== 'Identifier') continue
            const key = propertyName(prop.key, prop.computed, scope)
            if (key === 'get' || key === 'set') scope[prop.value.name] = key
          }
        }
      }
    }
    const member = node.type === 'AssignmentExpression' ? node.left :
      node.type === 'CallExpression' ? node.callee : undefined
    if (member?.type === 'MemberExpression') {
      const key = propertyName(member.property, member.computed, scope)
      const event = node.type === 'CallExpression' && key === 'addEventListener' && node.arguments[0]
        ? resolve(node.arguments[0], scope) : undefined
      // A submit handler or a dynamic event may replace a direct click.
      if (key === 'onsubmit' || event === ':submit' || (key === 'addEventListener' && !event)) clicks.add(undefined)
      const handler = node.type === 'AssignmentExpression' && key === 'onclick' ? node.right :
        node.type === 'CallExpression' && event === ':click' ? node.arguments[1] : undefined
      if (handler && !(handler.type === 'Literal' && !handler.value)) {
        const target = resolve(member.object, scope)
        clicks.add(target?.startsWith('element:') ? target.slice(8) : undefined)
      }
    }
    if (node.type === 'MemberExpression' && resolve(node, scope) === 'available') found.add('available')
    if (node.type === 'CallExpression') {
      const method = resolve(node.callee, scope)
      if (method === 'get' || method === 'set') {
        found.add(method)
        const key = node.arguments[0] && resolve(node.arguments[0], scope)
        if (key?.startsWith(':')) found.add(method + key)
      }
    }
    for (const value of Object.values(node).reverse()) {
      const children = Array.isArray(value) ? value : [value]
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i]
        if (typeof child?.type === 'string') stack.push({ node:child, scope })
      }
    }
  }
  return { found, clicks }
}

type Element = DefaultTreeAdapterMap['element']

// Only compare selectors we can establish in the initial fragment. Dynamic
// targets and unsupported CSS still need the isolated browser checks.
function staticMatches(root: DefaultTreeAdapterMap['documentFragment'], selector: string, matchElement?: (element: Element) => void) {
  const token = /([\w-]+)|([#.])([\w-]+)|\[\s*([\w-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([\w-]+))\s*)?\]/y
  type Test = (el: Element) => boolean
  const groups: Test[][] = [[]]
  const direct = new Set<number>()
  const separator = /\s*>\s*|\s+/y
  const source = selector.trim()
  while (token.lastIndex < source.length) {
    separator.lastIndex = token.lastIndex
    const gap = separator.exec(source)
    if (gap) {
      if (!groups.at(-1)!.length) return 0
      if (gap[0].includes('>')) direct.add(groups.length)
      groups.push([])
      token.lastIndex = separator.lastIndex
    }
    const tests = groups.at(-1)!
    const match = token.exec(source)
    if (!match) return 0
    const [, tag, prefix, name, attr, double, single, bare] = match
    if (tag && tests.length) return 0
    if (tag) tests.push(el => el.tagName === tag.toLowerCase())
    else {
      const key = prefix === '#' ? 'id' : prefix === '.' ? 'class' : attr!.toLowerCase()
      const expected = name ?? double ?? single ?? bare
      tests.push(el => el.attrs.some(a => a.name === key && (prefix === '.' ?
        a.value.split(/\s+/).includes(name!) : expected === undefined || a.value === expected)))
    }
  }
  if (!groups.at(-1)!.length) return 0
  let count = 0
  // Track matching prefixes on this branch, including direct-child constraints.
  const stack = [{ node:root as DefaultTreeAdapterMap['node'], eligible:[0] }]
  while (stack.length) {
    const { node, eligible } = stack.pop()!
    if (!('childNodes' in node)) continue
    const next = new Set<number>()
    for (const index of eligible) {
      if (!direct.has(index)) next.add(index)
      if (!('tagName' in node) || !groups[index]!.every(test => test(node))) continue
      if (index + 1 === groups.length) {
        count++
        matchElement?.(node)
      }
      else next.add(index + 1)
    }
    const children = [...next]
    for (const child of node.childNodes) stack.push({ node:child, eligible:children })
  }
  return count
}

// Unknown targets can delegate clicks. Only compare uniquely resolved controls,
// and bound the number of extra fragment walks for generated scripts.
function boundControls(root: DefaultTreeAdapterMap['documentFragment'], clicks: Set<string | undefined>) {
  if (clicks.size > 32) return
  const controls = new Set<Element>()
  for (const selector of clicks) {
    let control: Element | undefined
    if (!selector || selector.length > 160 || staticMatches(root, selector, el => { control = el }) !== 1) return
    controls.add(control!)
  }
  return controls
}

function handlesClick(control: Element, targets: Set<Element>) {
  for (let node: Element | null = control; node; node = node.parentNode && 'tagName' in node.parentNode ? node.parentNode : null) {
    if (targets.has(node)) return true
  }
  return false
}

export function verifiedRepair(original: SourceFiles, raw: string, architecture: Architecture,
  scenario: Scenario | null, previousScenario?: Scenario | null): SourceFiles {
  try {
    const repaired = applyRepair(original, raw)
    validateFiles(repaired, architecture)
    const changed = original.js !== repaired.js
    const oldCode = changed ? evidence(original.js) : undefined
    const newCode = changed ? evidence(repaired.js) : undefined
    if (oldCode && newCode) {
      for (const item of oldCode.found) {
        if (!newCode.found.has(item)) throw new Error()
      }
    }
    if ((scenario || previousScenario) && (changed || original.html !== repaired.html)) {
      const before = parseFragment(original.html)
      const after = parseFragment(repaired.html)
      // Protect both trials where the controls still exist in the candidate.
      // Do not require the repair to reintroduce targets already absent before it.
      const clicks = new Set<string>()
      const selectors = new Set<string>()
      for (const trial of [scenario, previousScenario]) {
        if (!trial) continue
        for (const step of trial.steps) {
          selectors.add(step.selector)
          if (step.action === 'click') clicks.add(step.selector)
        }
        if (trial.reopen) {
          selectors.add(trial.reopen.input)
          selectors.add(trial.reopen.target)
        }
      }
      // An HTML edit can redirect an unchanged listener to a different control.
      const oldBindings = clicks.size ? (oldCode ?? evidence(original.js)).clicks : undefined
      const newBindings = clicks.size ? newCode?.clicks ?? oldBindings : undefined
      const oldControls = oldBindings && boundControls(before, oldBindings)
      const newControls = newBindings && boundControls(after, newBindings)
      for (const selector of selectors) {
        let originalControl: Element | undefined
        let repairedControl: Element | undefined
        const count = staticMatches(before, selector, el => { originalControl = el })
        if (!count) continue
        const remaining = staticMatches(after, selector, el => { repairedControl = el })
        if (!remaining || (count === 1 && remaining !== 1)) throw new Error()
        if (count === 1 && clicks.has(selector) && oldControls?.has(originalControl!) &&
            newControls && !handlesClick(repairedControl!, newControls)) throw new Error()
      }
    }
    return repaired
  } catch {
    throw new Error('Invalid source repair')
  }
}
