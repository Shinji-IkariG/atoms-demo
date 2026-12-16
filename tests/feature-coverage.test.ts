import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { featureCoverage } from '../bridge/feature-coverage.ts'

const brief: AgentBrief = {
  kind: 'build', original: '旧需求', current: null,
  instruction: '为多个客户处理内容营销、不同稿件和脚本、日历与待办',
}
const candidate: Blueprint = {
  goal: '客户内容营销', steps: ['撰写稿件'], storage: '保存日历', checks: ['切换客户'],
  limits: ['不做脚本'], questions: [],
}

test('checks current deliverables without counting a limitation as evidence', () => {
  const result = featureCoverage(brief, candidate)
  assert.equal(result.source, 'instruction')
  assert.deepEqual(result.reviewTerms, ['脚本', '待办'])
  const complete = featureCoverage(brief, { ...candidate, architecture: {
    audience: '编辑', modules: ['待办清单'], flow: '选定稿件后填写日期', recovery: '重试',
    ai: { purpose: '改写', input: '稿件', output: '脚本' },
  } })
  assert.deepEqual(complete.reviewTerms, [])
  assert.match(complete.guidance, /不能证明/)
})

test('approved edits and later exclusions override historical scope', () => {
  const plan = '登记候补、库存、订单\n请优先采纳我的反馈：去掉库存和订单'
  const result = featureCoverage({ ...brief, plan }, { ...candidate, goal: '登记' })
  assert.equal(result.source, 'plan')
  assert.deepEqual(result.reviewTerms, ['候补'])
  assert.deepEqual(featureCoverage({ ...brief, plan: plan + '\n请优先采纳我的反馈：只保留体重' }, candidate).reviewTerms, ['体重'])
})

test('single tool, punctuation, repeated words and stop words', () => {
  for (const instruction of ['请帮我做一个简单的应用！', '个人工具：体重、体 重。', 'Please build a WEIGHT tool.']) {
    assert.deepEqual(featureCoverage({ ...brief, instruction }, { ...candidate, goal: '体重 weight' }).reviewTerms, [])
  }
})

test('shop terms remain advisory even with synonyms and unselected choices', () => {
  const result = featureCoverage({ ...brief, instruction: '店铺管理：库存、订单、退款' }, {
    ...candidate, goal: '店铺存货和订单', questions: [{ question: '是否退款？', choices: ['是', '否'] }],
  })
  assert.deepEqual(result.reviewTerms, ['库存', '退款'])
  assert.match(result.guidance, /近义/)
})

test('bounded and deterministic across long lists', () => {
  const input = { ...brief, instruction: Array.from({ length: 80 }, (_, i) => 'item' + i).join(',') }
  const result = featureCoverage(input, candidate)
  assert.equal(result.truncated, true)
  assert.equal(result.reviewTerms.length, 24)
  assert.deepEqual(result, featureCoverage(input, candidate))
})

test('proposal labels and inline scope reductions do not revive removed work', () => {
  const plan = '库存、订单，只保留订单\n【应用设计】\n模块分工 · 订单\n处理方式 · 仅用本地逻辑，不调用应用内 AI。\n范围 · 不对接物流'
  assert.deepEqual(featureCoverage({ ...brief, plan }, candidate).reviewTerms, ['订单'])
})

test('cancellation can trigger a transition while later feedback can remove scope', () => {
  const plan = '登记候补，取消正选后最早候补转正。库存，取消库存。定时提醒，取消定时提醒'
  const result = featureCoverage({ ...brief, plan }, { ...candidate, goal: '登记' })
  assert.deepEqual(result.reviewTerms, ['候补', '正选', '最早', '转正'])
})

test('selected answers survive question punctuation without importing options', () => {
  const plan = '库存还是订单？：订单\n是否退款？\nWhich tool?: weight'
  assert.deepEqual(featureCoverage({ ...brief, plan }, candidate).reviewTerms, ['订单', 'weight'])
})
