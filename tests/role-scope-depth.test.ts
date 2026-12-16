import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview, productDepth } from '../bridge/product-depth.ts'

const design = {
  goal: 'Fulfillment', architecture: { modules: ['Catalog', 'Stock', 'Delivery'],
    audience: 'Team', flow: 'Dispatch', ai: null, recovery: 'Retry' },
  steps: ['Select', 'Reserve', 'Ship'], checks: ['Stock updated', 'Shipment visible'],
  storage: 'Local', limits: [], questions: [],
}
const hub = '配送与库存联动工作台'
const shop = 'A video game retail platform managing orders, shipping and inventory'

function check(instruction: string, platform: boolean, plan?: string) {
  const brief: AgentBrief = { kind: 'build', original: instruction, instruction, current: null, plan }
  assert.equal(productDepth(brief), platform ? 'platform' : 'focused', plan ?? instruction)
  assert.equal(needsProductReview(brief, design), platform, plan ?? instruction)
}

test('record permissions leave the operational scope intact', () => {
  for (const request of [
    hub + '。成员只改本人创建的记录', hub + '，每人仅调整自己的配送单',
    'Inventory and shipping workspace. Members can only edit their own records.',
    'Linked orders and inventory. Editors only change assigned items.',
    shop, '小游戏发行管理后台，订单与账单联动',
  ]) {
    check(request, true)
    check('Static page', true, request)
  }
})

test('games, presentations and explicit component edits stay focused', () => {
  for (const request of [
    '制作库存与配送联动的小游戏', 'Build a video game with linked orders and inventory',
    'A platformer with linked orders and inventory', hub + '的静态展示页',
    'Landing page for ' + shop, '请只改' + hub + '的筛选组件',
    'Only edit the order and inventory workspace header',
  ]) check(request, false)
  for (const note of ['仅修改配送按钮', 'Just fix the order table', '只保留库存卡片']) {
    check(shop, false, hub + '\n请优先采纳我的反馈：' + note)
  }
})
