import { parse, type AnyNode } from 'acorn'
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import type { SourceFiles } from '../shared/contracts.ts'
import type { parseCritique } from './product-critic.ts'

type Issue = ReturnType<typeof parseCritique>['issues'][number]

function needsBehaviorChange({ risk, gap, change }: Issue) {
  if (risk === 'calculation' || risk === 'isolation' || risk === 'persistence') return true
  if (risk !== 'outcome') return false
  // Outcome also covers presentation. Require affirmative evidence of a data operation.
  const description = gap + ' ' + change
  if (/遮挡|遮住|不可见|看不清|溢出|布局|样式|对比度|隐藏|截断|配色|字号|宽度|排版|clipped|hidden|contrast|layout|styling/i.test(description)) return false
  const dataRule = /计算|合计|总数|均值|平均|最[高低大小]|累计|扣减|库存|超[订额限]|重叠|去重|重复|覆盖|串改|批号|编号|只读|权限|保存|持久化|刷新|重开|写入|追加|删除|撤销|隔离/
  const operation = /\b(total|sum|average|calculate|persist|reload|duplicate|overwrite|delete|read.only)\b/i
  return dataRule.test(description) || operation.test(description)
}

// Only discard standalone literal style writes. An expression on either side
// could perform work, and a computed property could be an application binding.
function decorative(node: AnyNode) {
  if (node.type === 'EmptyStatement') return true
  if (node.type !== 'ExpressionStatement' || node.expression.type !== 'AssignmentExpression') return false
  const { left, right, operator } = node.expression
  if (operator !== '=' || right.type !== 'Literal' || left.type !== 'MemberExpression' ||
      left.computed || left.property.type !== 'Identifier') return false
  const target = left.object
  return target.type === 'MemberExpression' && target.object.type === 'Identifier' &&
    !target.computed && target.property.type === 'Identifier' && target.property.name === 'style' &&
    /^(color|backgroundColor|fontSize|fontWeight|borderRadius|width|height|margin|padding)$/.test(left.property.name)
}

function program(js: string) {
  // Compare syntax trees so comments, indentation and quote changes don't count.
  // Keep template raw strings (observable by tags) and ASI-sensitive structure.
  return JSON.stringify(parse(js, { ecmaVersion:'latest' }), function (key, value) {
    if (key === 'body' && Array.isArray(value)) return value.filter(node => !decorative(node))
    if (key === 'start' || key === 'end' || (key === 'raw' && this.type === 'Literal')) return
    return typeof value === 'bigint' ? String(value) : value
  })
}

function bindings(html: string, js: string) {
  // Keep structure when the program may depend on ancestry or sibling order.
  const structural = /parentNode|parentElement|children|childNodes|ElementChild|Sibling|closest|matches|querySelector(?:All)?\s*\(\s*['"`][^'"\x60]*[>+~ ]/.test(js)
  const wrapperSelector = /\b(div|section|span)\b|className|classList|getElementsByClassName|['"`]\.[\w-]/.test(js)
  const result: unknown[] = []
  const stack: (DefaultTreeAdapterMap['node'] | null)[] = [parseFragment(html)]
  while (stack.length) {
    const node = stack.pop()
    if (!node) {
      result.push(null)
      continue
    }
    if ('tagName' in node) {
      // Keep class selectors, form constraints, data attributes and control order.
      const attrs = node.attrs.filter(a => a.name !== 'style').sort((a,b) => a.name.localeCompare(b.name))
      if (!structural && !wrapperSelector && /^(div|span|section)$/.test(node.tagName) &&
          attrs.every(a => a.name === 'class')) {
        stack.push(...node.childNodes)
        continue
      }
      result.push([node.tagName, attrs])
      if ('content' in node) stack.push(node.content)
    }
    if ('childNodes' in node) {
      // End markers preserve grouping after flattening presentation wrappers.
      stack.push(null)
      stack.push(...node.childNodes)
    } else if ('value' in node && node.parentNode && 'tagName' in node.parentNode) {
      const parent = node.parentNode
      if (['option','textarea','script'].includes(parent.tagName) ||
          (parent.tagName === 'output' && parent.attrs.some(a => a.name === 'id' && a.value && js.includes(a.value)))) {
        result.push(node.value)
      }
    }
  }
  return JSON.stringify(result)
}

// A changed binding or program is a possibility, never proof of a successful repair.
export function unsupportedRepair(before: SourceFiles, after: SourceFiles, resolved: Issue[]) {
  if (!resolved.some(needsBehaviorChange)) return false
  if (before.js !== after.js && program(before.js) !== program(after.js)) return false
  return before.html === after.html || bindings(before.html, before.js) === bindings(after.html, before.js)
}
