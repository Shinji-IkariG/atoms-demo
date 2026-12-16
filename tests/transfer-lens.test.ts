import assert from 'node:assert/strict'
import test from 'node:test'
import { domainLens } from '../bridge/domain-lens.ts'
import { promptFor } from '../bridge/prompt.ts'

function brief(instruction: string, kind: 'plan' | 'build' = 'build') {
  return { kind, instruction, original: instruction, current: null }
}

const constraint = /保存前.*可用余量.*冻结量.*一并提交.*失败保留原占用.*回退.*验证并发.*重复释放/

for (const request of [
  '排练室管理系统，预约和候补联动，成员能把预约挪到另一个时段，签到同步更新。',
  '团购管理系统，订单与仓库联动，多人下单先冻结对应商品库存，取消订单后释放。',
  'Build a booking management platform with reservations and check-in. Let members swap reservations across rooms.',
  'Build an order management platform with products and shipments. Reserve stock for pending orders.',
]) {
  test(request, () => {
    for (const kind of ['plan', 'build'] as const) {
      const input = brief(request, kind)
      assert.match(domainLens(input), constraint)
      assert.match(promptFor(input).split('Here is the complete input as JSON:')[0] ?? '', constraint)
    }
  })
}

test('waitlist moves and holds also work without a booking module', () => {
  for (const request of ['允许候补成员互换席位', '下单后库存冻结', 'Move waitlist entries to another session']) {
    assert.match(domainLens(brief(request)), constraint)
  }
})

test('ordinary operations, displays and unrelated moves stay local', () => {
  for (const request of [
    '预约管理，满员转候补', '仓库盘点商品库存，冻结异常账户', '仅展示预约改期记录',
    '客户跟进改期。预约管理支持取消', 'Read-only report of stock holds',
    'Move cards between columns. Show booking counts.', 'Manage inventory and lock accounts',
  ]) assert.doesNotMatch(domainLens(brief(request)), /失败保留原占用/, request)
  assert.equal(domainLens({ ...brief('预约改期'), plan: '只保留个人日历' }), '')
})

test('combined guidance includes a single bounded allocation check', () => {
  const request = '品牌文案日历生成式搜索可见性预约改期候补客户跟进冻结商品库存报修派工领料验收。'
  const result = domainLens(brief(request.repeat(50)))
  assert.equal(result.match(/失败保留原占用/g)?.length, 1)
  assert.ok(result.length <= 1200)
})
