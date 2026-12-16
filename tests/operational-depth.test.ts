import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview, productDepth } from '../bridge/product-depth.ts'

const brief = (instruction: string, extra: Partial<AgentBrief> = {}): AgentBrief =>
  ({ kind: 'build', original: instruction, instruction, current: null, ...extra })
const design = {
  goal: '跟踪进度', architecture: { modules: ['受理', '执行', '归档'], audience: '团队',
    flow: '按阶段推进', ai: null, recovery: '重试' },
  steps: ['受理', '执行', '归档'], checks: ['记录独立', '状态可追溯'], storage: '本地', limits: [], questions: [],
}
const site = '品牌官网和管理后台，商品、订单与库存联动'
const lifecycle = '钻井平台，按井位管理勘测、钻进、完井归档'

for (const request of [
  site, lifecycle,
  '官网展示产品，后台管理订单与库存联动',
  '钻井平台，井位勘测，钻进，完井归档',
  'Official website and back office to manage orders and inventory',
  'Official website with an admin dashboard for linked orders and inventory',
  'Track multiple wells from surveying through drilling to completion on a drilling platform',
  '管理多个展品，从征集经修复到移交',
  'Track each specimen from intake through preparation to handover',
]) {
  test(request, () => {
    assert.equal(productDepth(brief(request)), 'platform')
    assert.equal(needsProductReview(brief(request), design), true)
  })
}

for (const request of [
  '官网介绍管理后台的商品、订单与库存联动',
  '官网上展示客户、预约、账单管理平台',
  'Official site describing an admin dashboard for linked orders and inventory',
  '官网预约和客户反馈同步更新', '后台订单库存联动的静态展示页',
  '钻井平台，搜索、筛选、导出井位记录',
  'A platform to search and export multiple records',
  '多个井位的勘测、钻进、完井归档小游戏',
  'A platform game with linked inventory and orders',
  '钻井平台，登记井位', 'Official website, no admin for linked orders and inventory',
  '官网，不需要后台订单和库存联动',
  'Official website without an admin dashboard for orders and inventory',
]) {
  test(request, () => {
    assert.equal(productDepth(brief(request)), 'focused')
    assert.equal(needsProductReview(brief(request), design), false)
  })
}

test('approved scope and targeted changes take precedence over design complexity', () => {
  for (const input of [
    brief(site, { plan: '品牌官网' }),
    brief(lifecycle, { plan: lifecycle + '\n请优先采纳我的反馈：只保留井位登记表' }),
    brief(site, { selection: '订单' }),
    brief('修改' + lifecycle + '的颜色', { current: { html: '', css: '', js: '' } }),
  ]) {
    assert.equal(productDepth(input), 'focused')
    assert.equal(needsProductReview(input, design), false)
  }
  assert.equal(productDepth(brief('品牌官网', { plan: site })), 'platform')
  assert.equal(needsProductReview(brief(lifecycle), { ...design, checks: [] }), false)
})
