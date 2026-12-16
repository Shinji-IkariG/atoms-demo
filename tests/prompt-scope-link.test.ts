import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import type { AgentBrief } from '../shared/contracts.ts'

function prompt(instruction: string, extra: Partial<AgentBrief> = {}) {
  return promptFor({ kind: 'build', original: instruction, instruction, current: null, ...extra })
    .split('Here is the complete input as JSON:')[0]!
}

const workflows = [
  '按箱领料，分批按件验收，余料退回',
  '借阅申请通过后借出，归还时核对册数',
  'Submit expenses, approve and settle in local currency',
] as const
const operations = /create the first record|interacting responsibilities|前后状态|出入库流水/

for (const kind of ['plan', 'build'] as const) {
  test(kind + ' links stages within the requested task', () => {
    const baseline = prompt('个人日历', { kind })
    assert.doesNotMatch(baseline, operations)
    for (const request of workflows) {
      const result = prompt(request, { kind })
      assert.match(result, /仅.*前后状态.*交接.*当量.*累计量.*重复生效/)
      assert.doesNotMatch(result, /create the first record|interacting responsibilities/)
      assert.ok(result.length - baseline.length < 200)
    }
  })

  test(kind + ' respects display scope and local edits', () => {
    for (const request of [
      '只读订单工作台，展示商品库存和审核记录',
      '订单和库存联动的只读看板，展示提交和审批各环节',
      '订单和库存联动的静态页面，展示提交和审批',
      'A read-only dashboard of linked orders and inventory from submit to approve',
      '领料、验收、退回的闯关游戏',
      '提交申请，不需要审批',
      '只改申请、审批、结算按钮的颜色',
      '登记完成时间，验收 · 列表可筛选',
    ]) {
      assert.doesNotMatch(prompt(request, { kind }), operations)
      assert.doesNotMatch(prompt(workflows[0], { kind, plan: request }), operations)
    }
    assert.doesNotMatch(prompt('只改标题颜色', {
      kind, current: { html: '', css: '', js: '' }, plan: workflows[1],
    }), operations)
  })
}
