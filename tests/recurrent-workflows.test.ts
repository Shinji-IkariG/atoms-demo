import assert from 'node:assert/strict'
import test from 'node:test'
import { domainLens } from '../bridge/domain-lens.ts'
import { promptFor } from '../bridge/prompt.ts'

const loans = '拓片借阅先登记函号再借出，归还时核对残页。重开后同题拓片按函号续记，连点归还只记一次。'
const tenants = '租户交接工作台关联验房工单和结算账单。首次登记钥匙编号，下一次从原单带出，同名租户按房号区分，改动押金后重新审核。'
const rehearsals = '琴房排练管理系统，预约时段与候补、签到联动。首次登记乐团，再约沿用编制，取消后保留记录且只腾出一次名额。'
const packs = '团体配货工作台关联订单、商品库存和配送。按队登记餐盒规格，下轮沿用后可改，分批发货核对余量，重复提交不能再扣。可用 AI 起草装箱说明，断网能手写。'
const resume = '排版一份个人简历，按年份排列展演经历，导出前预览。'
const calculation = '一次性计算拼花地砖的损耗率，输入净面积和铺设面积即可，不留记录。'

// Exclude the request itself so an echoed requirement cannot satisfy a check.
function guidance(instruction: string, kind: 'plan' | 'build' = 'build') {
  const brief = { kind, original: instruction, instruction, current: null }
  const [rules, input] = promptFor(brief).split('Here is the complete input as JSON:')
  assert.ok(rules && input)
  return { lens: domainLens(brief), rules }
}

for (const [request, constraint] of [
  [loans, /前后状态.*重复生效/],
  [tenants, /交接后双方待办/],
  [rehearsals, /取消只释放一次.*不会超订/],
  [packs, /重复提交不重复扣减/],
] as const) {
  test(request.slice(0, 4) + ' carries operational constraints into planning and generation', () => {
    for (const kind of ['plan', 'build'] as const) {
      const { lens, rules } = guidance(request, kind)
      assert.match(lens, constraint)
      assert.match(rules, constraint)
    }
  })
}

for (const request of [tenants, rehearsals, packs]) {
  test(request.slice(0, 4) + ' supports first entry and continuing from the correct saved record', () => {
    assert.match(guidance(request, 'plan').rules, /reuse outputs without retyping/)
    const { rules } = guidance(request)
    assert.match(rules, /create the first record/)
    assert.match(rules, /by ID, never by name or position/)
    assert.match(rules, /reopen items for the next step without retyping/)
    assert.match(rules, /editable source values/)
    assert.match(rules, /other record stayed unchanged/)
  })
}

test('changing reviewed settlement details requires a new approval', () => {
  assert.match(guidance(tenants).rules, /reviewed revision.*invalidate approval until separate reapproval/)
})

test('packing notes require per-request consent and remain editable after cancellation or offline', () => {
  const { rules } = guidance(packs)
  assert.match(rules, /confirmation each time, independent of build approval/)
  assert.match(rules, /On cancellation.*restore controls.*Preserve input, edits and the last accepted draft/)
  assert.match(rules, /absent or disabled.*keep manual editing usable/)
  assert.match(rules, /Offline HTML exports start empty.*separately/)
})

for (const request of [resume, calculation]) {
  test(request.slice(0, 4) + ' stays independent of recurring workflows', () => {
    for (const kind of ['plan', 'build'] as const) {
      const { lens, rules } = guidance(request, kind)
      assert.equal(lens, '')
      assert.doesNotMatch(rules, /前后状态|create the first record|reuse outputs without retyping|interacting responsibilities/)
    }
  })
}
