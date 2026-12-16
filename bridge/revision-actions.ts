import { parse, type AnyNode } from 'acorn'
import type { SourceFiles } from '../shared/contracts.ts'

type Files = Pick<SourceFiles, 'html' | 'js'>

// Scan only simple static tags. Skip raw text and inert markup, including
// strings that look like buttons inside attributes. Never evaluate scripts.
function controls(html: string) {
  const ids = new Set<string>()
  const buttons = new Map<string, string>()
  const tags = /<!--[\s\S]*?-->|<([a-z][\w:-]*)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi
  for (let match; (match = tags.exec(html));) {
    if (!match[1]) continue
    const tag = match[1].toLowerCase()
    if (/^(script|style|textarea|title|template|noscript)$/.test(tag)) {
      const end = new RegExp('</' + tag + '\\s*>', 'ig')
      end.lastIndex = tags.lastIndex
      if (!end.exec(html)) break
      tags.lastIndex = end.lastIndex
      continue
    }
    const attrs = new Map<string, string>()
    for (const [, key, double, single, bare] of match[2]!.matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g))
      attrs.set(key!.toLowerCase(), double ?? single ?? bare ?? '')
    const id = attrs.get('id')
    if (!id || !/^[\p{L}\p{N}_:-]+$/u.test(id)) continue
    if (ids.has(id)) {
      buttons.delete(id)
      continue
    }
    ids.add(id)
    const input = tag === 'input' && /^(button|submit|reset)$/i.test(attrs.get('type') ?? '')
    if (tag !== 'button' && !input && attrs.get('role') !== 'button') continue
    const label = attrs.get('aria-label') || (input ? attrs.get('value') : html.slice(tags.lastIndex, tags.lastIndex + 100).split('<')[0])
    buttons.set(id, (label || '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 40))
  }
  return buttons
}

function member(node: AnyNode) {
  return node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier'
    ? node.property.name : undefined
}

function target(node: AnyNode) {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return
  const owner = node.callee.object
  const arg = node.arguments[0]
  if (owner.type !== 'Identifier' || owner.name !== 'document' || arg?.type !== 'Literal' || typeof arg.value !== 'string') return
  const method = member(node.callee)
  if (method === 'getElementById') return arg.value
  if (method === 'querySelector' && arg.value.startsWith('#')) return arg.value.slice(1)
}

// Only literal DOM lookups and their simple const aliases qualify. A record
// property named onclick or a string containing source is not a binding.
function clicks(js: string) {
  const bound = new Set<string>()
  const stack = [{ node: parse(js, { ecmaVersion: 'latest' }) as AnyNode, aliases: new Map<string, string>() }]
  while (stack.length) {
    const frame = stack.pop()!
    const node = frame.node
    // Don't carry a lookup into a different block or callback where a
    // parameter or local data field could shadow it.
    const aliases = node.type === 'BlockStatement' || node.type === 'ArrowFunctionExpression'
      ? new Map<string, string>() : frame.aliases
    if (node.type === 'VariableDeclaration' && node.kind === 'const') {
      for (const { id, init } of node.declarations) {
        const key = init && target(init)
        if (key && id.type === 'Identifier') aliases.set(id.name, key)
      }
    }
    const binding = node.type === 'AssignmentExpression' && node.operator === '=' && member(node.left) === 'onclick' &&
      node.right.type !== 'Literal' ? node.left :
      node.type === 'CallExpression' && member(node.callee) === 'addEventListener' &&
      node.arguments[0]?.type === 'Literal' && node.arguments[0].value === 'click' && node.arguments[1] ? node.callee : null
    if (binding?.type === 'MemberExpression') {
      const owner = binding.object
      const key = owner.type === 'Identifier' ? aliases.get(owner.name) : target(owner)
      if (key) bound.add(key)
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (let i = child.length - 1; i >= 0; i--)
          if (child[i]) stack.push({ node: child[i], aliases })
      } else if (child && typeof child === 'object' && 'type' in child) stack.push({ node: child as AnyNode, aliases })
    }
  }
  return bound
}

export function revisionActions(before: Files | null, candidate: unknown) {
  if (!before || !candidate || typeof candidate !== 'object' || !('files' in candidate)) return
  const after = candidate.files as Partial<Files> | null
  if (typeof after?.html !== 'string' || typeof after.js !== 'string') return
  if (before.html === after.html && before.js === after.js) return
  const previous = controls(before.html)
  if (!previous.size) return
  const next = controls(after.html)
  const missing = []
  for (const [id, label] of previous) {
    if (!next.has(id)) missing.push({ id: id.slice(0, 48), label, missing: 'unique static button' })
    if (missing.length === 5) return missing
  }
  if (before.js !== after.js) {
    try {
      const current = clicks(after.js)
      for (const id of clicks(before.js)) {
        if (previous.has(id) && next.has(id) && !current.has(id))
          missing.push({ id: id.slice(0, 48), label: previous.get(id), missing: 'direct click binding' })
        if (missing.length === 5) break
      }
    } catch {
      // Unsupported syntax cannot establish a binding difference.
    }
  }
  return missing.length ? missing : undefined
}
