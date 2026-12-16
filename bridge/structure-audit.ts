import { parse, type AnyNode } from 'acorn'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import type { SourceFiles } from '../shared/contracts.ts'

function sample(items: string[], value: string) {
  const short = value.slice(0, 48).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim()
  if (short && items.length < 10 && !items.includes(short)) items.push(short)
}

function markup() {
  return {
    articles: 0, sections: 0, navigation: 0, links: 0, buttons: 0, forms: 0, fields: 0,
    controls: [] as string[], fieldNames: [] as string[], possiblePlaceholders: 0,
  }
}

function inspect(html: string, result: ReturnType<typeof markup>) {
  const stack: DefaultTreeAdapterMap['node'][] = [parseFragment(html)]
  while (stack.length) {
    const node = stack.pop()!
    if ('childNodes' in node) {
      for (let i = node.childNodes.length - 1; i >= 0; i--) stack.push(node.childNodes[i]!)
    }
    if (!('tagName' in node)) continue
    const attr = (name: string) => node.attrs.find(a => a.name === name)?.value
    const tag = node.tagName
    const role = attr('role')
    if (tag === 'article') result.articles++
    if (tag === 'section' || role === 'tabpanel') result.sections++
    if (tag === 'nav' || role === 'navigation' || role === 'tablist') result.navigation++
    if (tag === 'form' || role === 'form') result.forms++
    const button = tag === 'button' || role === 'button' || role === 'tab' ||
      (tag === 'input' && /^(button|submit|reset)$/i.test(attr('type') ?? ''))
    const link = tag === 'a' || role === 'link'
    if (button) result.buttons++
    if (link) result.links++
    if (link || button) {
      const label = node.childNodes.find(child => 'value' in child && child.value.trim())
      sample(result.controls, attr('aria-label') || attr('data-view') || attr('data-action') ||
        (label && 'value' in label ? label.value : attr('id') ?? ''))
      const href = attr('href')?.trim()
      if ((link && (!href || href === '#' || /^javascript:/i.test(href))) || attr('disabled') !== undefined)
        result.possiblePlaceholders++
    } else if (tag === 'select' || tag === 'textarea' || (tag === 'input' && attr('type') !== 'hidden')) {
      result.fields++
      sample(result.fieldNames, attr('name') || attr('aria-label') || attr('id') || tag)
    }
  }
}

function member(node: AnyNode) {
  if (node.type === 'Identifier') return node.name
  if (node.type !== 'MemberExpression') return ''
  if (!node.computed && node.property.type === 'Identifier') return node.property.name
  return node.property.type === 'Literal' && typeof node.property.value === 'string' ? node.property.value : ''
}

// Only syntactic observations. Samples are untrusted, and even dead code contributes.
export function structureEvidence(files: SourceFiles) {
  const html = markup()
  const possibleTemplates = markup()
  const calls: string[] = [], events: string[] = [], possibleDomChanges: string[] = []
  const effects = { storeReads: 0, storeWrites: 0, aiRequests: 0, alerts: 0, emptyListeners: 0 }
  let templateBudget = 32_000, fragments = 0, templatesLimited = false
  function template(value: string) {
    if (!/<[a-z]/i.test(value)) return
    if (fragments >= 32 || value.length > templateBudget) {
      templatesLimited = true
      return
    }
    fragments++
    templateBudget -= value.length
    inspect(value, possibleTemplates)
  }

  const incomplete: string[] = []
  try {
    inspect(files.html, html)
  } catch {
    incomplete.push('html')
  }
  try {
    const stack: AnyNode[] = [parse(files.js, { ecmaVersion: 'latest', sourceType: 'script' })]
    const enqueue = (value: unknown) => {
      if (value && typeof value === 'object' && 'type' in value && typeof value.type === 'string')
        stack.push(value as AnyNode)
    }
    while (stack.length) {
      const node = stack.pop()!
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) value.forEach(enqueue)
        else enqueue(value)
      }
      if (node.type === 'TemplateLiteral') template(node.quasis.map(q => q.value.cooked ?? '').join('…'))
      if (node.type === 'Literal' && typeof node.value === 'string') template(node.value)
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
        const key = member(node.left)
        if (/^(innerHTML|outerHTML|textContent|innerText|hidden|className)$/.test(key)) sample(possibleDomChanges, key)
        if (/^on[a-z]+$/.test(key)) sample(events, key.slice(2))
      }
      if (node.type !== 'CallExpression') continue
      const name = member(node.callee)
      const owner = node.callee.type === 'MemberExpression' ? member(node.callee.object) : ''
      sample(calls, owner ? owner + '.' + name : name)
      if (owner === 'appStore' && name === 'get') effects.storeReads++
      if (owner === 'appStore' && name === 'set') effects.storeWrites++
      if (owner === 'appAI' && name === 'generate') effects.aiRequests++
      if (name === 'alert') effects.alerts++
      if (/^(createElement|append|appendChild|prepend|replaceChildren|replaceWith|insertAdjacentHTML|remove|setAttribute)$/.test(name) ||
        (owner === 'classList' && /^(toggle|add|remove)$/.test(name))) sample(possibleDomChanges, name)
      if (name === 'addEventListener') {
        const [event, handler] = node.arguments
        sample(events, event?.type === 'Literal' && typeof event.value === 'string' ? event.value : '(dynamic)')
        if ((handler?.type === 'ArrowFunctionExpression' || handler?.type === 'FunctionExpression') &&
          handler.body.type === 'BlockStatement' && !handler.body.body.length) effects.emptyListeners++
      }
    }
  } catch {
    incomplete.push('js')
  }
  return {
    scope: 'Untrusted static hints only. Samples are capped. Reachability and business behavior are unverified.',
    html, possibleTemplates, templatesLimited, calls, events, possibleDomChanges, effects, incomplete,
  }
}
