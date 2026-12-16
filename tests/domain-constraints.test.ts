import assert from 'node:assert/strict'
import test from 'node:test'
import { domainLens } from '../bridge/domain-lens.ts'

function lens(instruction: string, plan?: string) {
  return domainLens({ kind: 'build', original: instruction, instruction, current: null, plan })
}

for (const [workflow, display] of [
  ['借阅申请通过后借出，归还时核对册数', '仅展示借阅申请和归还统计'],
  ['按箱领料，分批按件验收，余料退回', '单页小游戏，领料后验收得分'],
  ['Submit expenses, approve and settle in local currency', 'Read-only chart of submit and approve times'],
  ['展品状态从在途转为在馆', '只展示展品状态从在途转为在馆的时间'],
] as const) {
  test(workflow, () => {
    const result = lens(workflow)
    assert.match(result, /前后状态.*交接.*当量.*例外.*重复生效/)
    assert.doesNotMatch(result, /库存|预约|稿件|报修/)
    assert.ok(result.length < 350)
    assert.equal(lens(display), '')
  })
}

test('scope reductions protect displays and games even with existing domain matches', () => {
  const initial = '商品库存申请出库后复核'
  assert.match(lens(initial), /交接.*流水/s)
  for (const change of ['只做单页小游戏，商品库存申请出库后复核', '仅展示商品库存和复核记录', '改为个人日历']) {
    assert.equal(lens(initial, initial + '。' + change), '')
  }
  assert.equal(lens('提交申请，不需要审批'), '')
})

test('combined guidance stays bounded regardless of repetition', () => {
  const input = '品牌文案日历生成式搜索可见性预约候补客户跟进商品库存报修派工领料验收，虚构样本甲。'
  const result = lens(input.repeat(50))
  assert.equal(result, lens(input))
  assert.ok(result.length <= 1200)
  assert.doesNotMatch(result, /虚构样本甲/)
})

test('a local visibility limit preserves the underlying workflow', () => {
  assert.match(lens('履约申请交接，摘要仅展示数量'), /交接/)
  assert.match(lens('草拟 → 待评估 → 已归档'), /前后状态/)
})
