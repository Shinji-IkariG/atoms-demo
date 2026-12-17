import { parse, type AnyNode } from 'acorn'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import type { SourceFiles } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import type { Scenario } from '../shared/checks.ts'

type ReviewContext = { blueprint?: Blueprint | null, scenario?: Scenario | null }

// Compare whole responsibilities after folding common wrappers and synonyms.
// Preserve the object and operation so editing and deleting stay distinct.
function responsibility(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/提供|支持|负责|统一|高效|便捷|功能|模块|中心|页面|管理|维护|\b(?:provides?|supports?|manage|maintain|management|module|center|page|the)\b/g, '')
    .replace(/顾客|客户|\b(?:customers?|clients?)\b/g, '客户')
    .replace(/文稿|稿件|草稿|\bdrafts?\b/g, '稿件')
    .replace(/待办事项|待办|任务|\b(?:tasks?|to-dos?)\b/g, '任务')
    .replace(/新建|新增|创建|添加|\b(?:create|add)\b/g, '新增')
    .replace(/修改|编辑|更新|\b(?:edit|modify|update)\b/g, '编辑')
    .replace(/[\s\p{P}]+/gu, '')
}

function moduleHints(modules: string[]) {
  const seen = new Map<string, number>()
  const generic: number[] = [], repeated: number[][] = []
  modules.forEach((description, i) => {
    const key = responsibility(description)
    if (/^(?:数据|内容|信息|业务|记录|操作|综合|核心|基础|data|content|information|records|operations|core|basic)?$/.test(key))
      generic.push(i + 1)
    const first = seen.get(key)
    if (first) repeated.push([first, i + 1])
    else seen.set(key, i + 1)
  })
  return { generic, repeated }
}

function scenarioHint(scenario: Scenario | null | undefined) {
  if (!scenario) return 'absent'
  const inputs = new Map<string, string>()
  let acted = false
  for (const { action, selector, value } of scenario.steps) {
    if (action === 'fill' || action === 'select') {
      inputs.set(selector, value)
      acted = true
    } else if (action === 'click') acted = true
    else if (acted && action !== 'visible' && !(action === 'value' && inputs.get(selector) === value))
      return 'possible-outcome'
  }
  return 'no-outcome-beyond-visibility-or-echo'
}

function workflowHints({ blueprint, scenario }: ReviewContext) {
  const design = blueprint?.architecture
  const traces = design && blueprint ? [design.flow, ...blueprint.steps, ...blueprint.checks] : []
  const transfer = /(?:回写|带入|关联到|同步到|转为|自动扣减)\p{L}|\b(?:syncs? to|propagates? to|written back to|deducts? from|linked to|converted to) \w/iu
  const viewChange = /(?:列表|日历|看板|视图|库存|余额).{0,8}(?:同步更新|自动刷新|自动减少)|(?:更新|刷新|同步至).{0,8}(?:列表|日历|看板|视图|库存|余额)|\b(?:updates?|refreshes?) (?:the )?(?:\w+ )?(?:view|list|calendar|board|inventory|balance)\b/i
  return {
    modules: design ? moduleHints(design.modules) : null,
    possibleHandoff: design && design.modules.length > 1 ? traces.some(line => transfer.test(line) || viewChange.test(line)) : null,
    scenario: scenarioHint(scenario),
    guidance: '模块序号从 1 起。仅在需要联动时复核同一记录如何影响其他视图。描述相似或未找到线索不证明缺失。',
  }
}

function sample(items: string[], value: string) {
  const short = value.slice(0, 48).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim()
  if (short && items.length < 10 && !items.includes(short)) items.push(short)
}

function markup() {
  return {
    articles: 0, sections: 0, sectionsWithoutControls: 0, navigation: 0, links: 0, buttons: 0, forms: 0, fields: 0,
    controls: [] as string[], fieldNames: [] as string[], possiblePlaceholders: 0,
  }
}

function inspect(html: string, result: ReturnType<typeof markup>) {
  const stack: DefaultTreeAdapterMap['node'][] = [parseFragment(html)]
  const sections = new Set<DefaultTreeAdapterMap['node']>()
  const visited = new WeakSet<DefaultTreeAdapterMap['node']>()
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
    if (tag === 'section' || role === 'tabpanel') { result.sections++; sections.add(node) }
    if (tag === 'nav' || role === 'navigation' || role === 'tablist') result.navigation++
    if (tag === 'form' || role === 'form') result.forms++
    const button = tag === 'button' || role === 'button' || role === 'tab' ||
      (tag === 'input' && /^(button|submit|reset)$/i.test(attr('type') ?? ''))
    const link = tag === 'a' || role === 'link'
    if (button) result.buttons++
    if (link) result.links++
    const field = tag === 'select' || tag === 'textarea' || (tag === 'input' && attr('type') !== 'hidden')
    if (link || button || field) {
      // Each ancestor is visited at most once, even for deeply nested panels.
      let parent = node.parentNode
      while (parent && !visited.has(parent)) {
        visited.add(parent)
        sections.delete(parent)
        parent = 'parentNode' in parent ? parent.parentNode : null
      }
    }
    if (link || button) {
      const label = node.childNodes.find(child => 'value' in child && child.value.trim())
      sample(result.controls, attr('aria-label') || attr('data-view') || attr('data-action') ||
        (label && 'value' in label ? label.value : attr('id') ?? ''))
      const href = attr('href')?.trim()
      if ((link && (!href || href === '#' || /^javascript:/i.test(href))) || attr('disabled') !== undefined)
        result.possiblePlaceholders++
    } else if (field) {
      result.fields++
      sample(result.fieldNames, attr('name') || attr('aria-label') || attr('id') || tag)
    }
  }
  result.sectionsWithoutControls += sections.size
}

// Property names like options.once also start with "on". Count known UI actions only.
const actionProperty = /^on(?:click|dblclick|change|input|submit|reset|drop|keydown|keyup|pointerdown|pointerup|touchstart|touchend)$/

function emptyHandler(handler?: AnyNode) {
  return (handler?.type === 'ArrowFunctionExpression' || handler?.type === 'FunctionExpression') &&
    handler.params.every(param => param.type === 'Identifier') &&
    handler.body.type === 'BlockStatement' && !handler.body.body.length
}

function member(node: AnyNode) {
  if (node.type === 'Identifier') return node.name
  if (node.type !== 'MemberExpression') return ''
  if (!node.computed && node.property.type === 'Identifier') return node.property.name
  return node.property.type === 'Literal' && typeof node.property.value === 'string' ? node.property.value : ''
}

// Follow simple bindings in source order. These are candidate references only:
// scope, mutations and the actual use of a read result still need review.
function retentionHints(nodes: AnyNode[], effects: { storeReads: number, storeWrites: number }, incomplete: boolean) {
  type Ref = 'window' | 'store' | 'get' | 'set' | 'array' | { key: string }
  const refs = new Map<string, Ref | undefined>([
    ['window', 'window'], ['globalThis', 'window'], ['appStore', 'store'],
  ])
  const reads = new Set<string>(), writes = new Set<string>()
  let unknown = incomplete, literalArrayRenders = 0

  function property(owner: Ref | undefined, name: string): Ref | undefined {
    if (owner === 'window' && name === 'appStore') return 'store'
    if (owner === 'store' && (name === 'get' || name === 'set')) return name
  }

  function resolve(node?: AnyNode, depth = 0): Ref | undefined {
    if (!node || depth > 6) return
    if (node.type === 'Identifier') return refs.get(node.name)
    if (node.type === 'Literal' && typeof node.value === 'string') return { key: node.value }
    if (node.type === 'ArrayExpression' && node.elements.length &&
      node.elements.every(item => item?.type === 'Literal' || item?.type === 'ObjectExpression')) return 'array'
    if (node.type === 'MemberExpression') return property(resolve(node.object, depth + 1), member(node))
  }

  // The audit stack visits siblings last-first. Reverse it to see declarations
  // before subsequent uses without changing the existing sample order.
  for (const node of nodes.reverse()) {
    if (node.type === 'VariableDeclarator') {
      const source = resolve(node.init ?? undefined)
      if (node.id.type === 'Identifier') refs.set(node.id.name, source)
      if (node.id.type === 'ObjectPattern') {
        for (const part of node.id.properties) {
          if (part.type === 'Property' && !part.computed && part.value.type === 'Identifier')
            refs.set(part.value.name, property(source, member(part.key)))
        }
      }
    }
    if (node.type === 'AssignmentExpression' && node.left.type === 'Identifier')
      refs.set(node.left.name, node.operator === '=' ? resolve(node.right) : undefined)
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' &&
      /^(innerHTML|textContent|innerText)$/.test(member(node.left))) {
      let value: AnyNode = node.right
      if (value.type === 'CallExpression' && value.callee.type === 'MemberExpression' &&
        member(value.callee) === 'join') value = value.callee.object
      if (value.type === 'CallExpression' && value.callee.type === 'MemberExpression' &&
        member(value.callee) === 'map' && resolve(value.callee.object) === 'array') literalArrayRenders++
    }
    if (node.type !== 'CallExpression') continue
    if (node.callee.type === 'MemberExpression' && !member(node.callee) &&
      resolve(node.callee.object) === 'store') unknown = true
    const method = resolve(node.callee)
    if (method !== 'get' && method !== 'set') continue
    if (method === 'get') effects.storeReads++
    else effects.storeWrites++
    const key = resolve(node.arguments[0])
    if (typeof key !== 'object') unknown = true
    else if (method === 'get') reads.add(key.key)
    else writes.add(key.key)
  }
  return {
    unmatchedWriteKeys: unknown ? null : [...writes].filter(key => !reads.has(key)).length,
    literalArrayRenders,
    guidance: '仅按需人工复核。未匹配写入键只统计可识别调用，null 表示未知。同键读取不证明恢复。数组可能是初始值，请追踪保存后切页与重开时同一记录的回显。',
  }
}

// Only syntactic observations. Samples are untrusted, and even dead code contributes.
export function structureEvidence(files: SourceFiles, context?: ReviewContext) {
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
  const retentionNodes: AnyNode[] = []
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
      if (node.type === 'VariableDeclarator' || node.type === 'CallExpression' || node.type === 'AssignmentExpression')
        retentionNodes.push(node)
      if (node.type === 'TemplateLiteral') template(node.quasis.map(q => q.value.cooked ?? '').join('…'))
      if (node.type === 'Literal' && typeof node.value === 'string') template(node.value)
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
        const key = member(node.left)
        if (/^(innerHTML|outerHTML|textContent|innerText|hidden|className)$/.test(key)) sample(possibleDomChanges, key)
        if (/^on[a-z]+$/.test(key)) {
          sample(events, key.slice(2))
          if (node.operator === '=' && actionProperty.test(key) && emptyHandler(node.right)) effects.emptyListeners++
        }
      }
      if (node.type !== 'CallExpression') continue
      const name = member(node.callee)
      const owner = node.callee.type === 'MemberExpression' ? member(node.callee.object) : ''
      sample(calls, owner ? owner + '.' + name : name)
      if (owner === 'appAI' && name === 'generate') effects.aiRequests++
      if (name === 'alert') effects.alerts++
      if (/^(createElement|append|appendChild|prepend|replaceChildren|replaceWith|insertAdjacentHTML|remove|setAttribute)$/.test(name) ||
        (owner === 'classList' && /^(toggle|add|remove)$/.test(name))) sample(possibleDomChanges, name)
      if (name === 'addEventListener') {
        const [event, handler] = node.arguments
        sample(events, event?.type === 'Literal' && typeof event.value === 'string' ? event.value : '(dynamic)')
        if (emptyHandler(handler)) effects.emptyListeners++
      }
    }
  } catch {
    incomplete.push('js')
  }
  return {
    ...(context ? { workflow: workflowHints(context) } : {}),
    retention: retentionHints(retentionNodes, effects, incomplete.includes('js')),
    scope: 'Untrusted static hints only. Samples are capped. Reachability and business behavior are unverified.',
    html, possibleTemplates, templatesLimited, calls, events, possibleDomChanges, effects, incomplete,
  }
}
