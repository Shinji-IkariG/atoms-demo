import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import { resolvedScope } from '../bridge/resolved-scope.ts'
import type { AgentBrief } from '../shared/contracts.ts'

const original = '全部功能都做，包括报价、采购、配送、报表'
const revised = '改为订单和库存联动工作台，附带配送。新增审批。Remove 配送 but keep 库存。成员只能看自己的记录。不要脑补报表。'
const plan = original + '\n请优先采纳我的反馈：' + revised

function checkPrompt(brief: AgentBrief) {
  const [rules, data] = promptFor(brief).split('Here is the complete input as JSON:')
  assert.equal(JSON.parse(data!).approvedPlan, brief.plan)
  return rules!
}

for (const limit of ['仅保留最近30天的记录', 'Only keep the last 30 days of records', '只保留2026-01-01之后的记录']) {
  test('重拟后记录期限不覆盖已确认的功能和权限 · ' + limit, () => {
    const brief: AgentBrief = { kind: 'plan', original, instruction: original, current: null, plan: plan + '\nFeedback: ' + limit }
    assert.match(checkPrompt(brief), /latest explicit feedback/)
    const build = { ...brief, kind: 'build' as const }
    const { text, focused } = resolvedScope(build)
    assert.match(text, /订单和库存联动工作台/)
    assert.match(text, /新增审批/)
    assert.match(text, /成员只能看自己的记录/)
    assert.ok(text.includes(limit.toLowerCase()))
    assert.doesNotMatch(text, /报价|采购|配送|报表/)
    assert.equal(focused, false)
    assert.match(checkPrompt(build), /Fully implement every approved workflow/)
  })
}

test('后续明确缩减为单项工具时不从旧需求补回功能', () => {
  const brief: AgentBrief = { kind: 'build', original, instruction: original, current: null,
    plan: plan + '\nFeedback: Only keep the 30 day planner' }
  const scope = resolvedScope(brief)
  assert.equal(scope.focused, true)
  assert.match(scope.text, /30 day planner/)
  assert.doesNotMatch(scope.text, /库存|审批|报价/)
  assert.match(checkPrompt(brief), /Keep the implementation focused/)
})
