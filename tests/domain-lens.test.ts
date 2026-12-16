import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { domainLens } from '../bridge/domain-lens.ts'

function lens(instruction: string, overrides: Partial<AgentBrief> = {}) {
  return domainLens({ kind: 'build', original: instruction, instruction, current: null, ...overrides })
}

const marketing = '为多个客户做内容营销，管理不同稿件和脚本、日历与待办'
test('content variants, evidence and execution stay distinct', () => {
  const result = lens(marketing, { kind: 'plan' })
  for (const term of ['来源', '长文', '短帖', '口播', '独立编辑', '改期', '实际发布', '未采集']) {
    assert.ok(result.includes(term))
  }
  assert.doesNotMatch(result, /回访|库存/)
  assert.match(lens('只做品牌文案'), /来源/)
  assert.doesNotMatch(lens('只做品牌文案'), /日历|待办/)
  assert.match(lens(marketing, { plan: marketing + '\n处理方式 · 仅用本地逻辑' }), /口播/)
})

test('visibility requires evidence', () => {
  for (const input of ['生成式引擎可见性', 'GEO 品牌提及', 'AI search citations']) {
    assert.match(lens(input), /有效样本分母/)
  }
})

test('standalone registration and capacity-based waitlists', () => {
  assert.match(lens('登记候补'), /防重复/)
  assert.doesNotMatch(lens('登记候补'), /时段/)
  assert.match(lens('预约满员转候补'), /超订[。\s]+候补/)
  assert.doesNotMatch(lens('管理预约时段'), /候补/)
})

test('follow-up and inventory have independent effects', () => {
  assert.match(lens('客户跟进'), /联系时间.*逾期/)
  assert.match(lens('店铺管理商品库存'), /流水.*重复扣减/)
})

test('ambiguous, unrelated and reduced scope', () => {
  for (const input of ['店铺管理', '个人日历与待办', '品牌', '脚本', '库存', 'GEO 地图', '预约', '客户名单', '客户端安装脚本', '个人笔记本，管理内容', '不要库存管理']) {
    assert.equal(lens(input), '')
  }
  assert.equal(lens('改为个人计时器', { original: marketing }), '')
  assert.equal(lens(marketing, { plan: marketing + '，只保留个人日历' }), '')
  assert.equal(lens(marketing, { plan: '登记候补' }), lens('登记候补'))
  assert.equal(lens('登记候补，不需要客户跟进'), lens('登记候补'))
})

test('combined guidance is bounded and never echoes inputs', () => {
  const result = lens(marketing + '，生成式引擎可见性，预约候补，客户跟进，商品库存，虚构星云商号')
  for (const term of ['口播', '日历', '样本', '超订', '递补', '回访', '流水']) assert.ok(result.includes(term))
  assert.ok(result.length <= 1200)
  assert.doesNotMatch(result, /星云商号|<script/)
})

test('shop guidance follows removals and survives presentation changes', () => {
  const shop = '店铺管理商品库存订单'
  const plan = shop + '\n请优先采纳我的反馈：'
  assert.doesNotMatch(lens(shop, { plan: plan + '删除库存和订单保留商品列表' }), /库存|扣减/)
  assert.equal(lens(shop, { plan: plan + '只要把导航改为暖色其他保留' }), lens(shop))
})

test('approved anonymous signup avoids contact requirements and repeated questions', () => {
  const result = lens('预约候补', { plan: '匿名登记候补' })
  assert.match(result, /防重复/)
  assert.match(result, /不再追问/)
  assert.doesNotMatch(result, /联系方式|手机号|邮箱|先确认|时段/)
})

test('domain checks cover independent editorial and repair steps', () => {
  assert.match(lens('服务不同客户的长文/图文/短视频口播/内容排期和待办'), /独立编辑.*\n.*改期/)
  assert.match(lens('品牌 GEO 系统多类文案和日历定时任务'), /不代表已执行/)
  assert.match(lens('维修工作台报修派单领料维修和验收联动'), /改派.*领料.*返修/s)
})
