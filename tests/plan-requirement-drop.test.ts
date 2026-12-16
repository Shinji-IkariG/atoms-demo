import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'

const link = '按批次号关联样本和报告'
const limit = '每批最多12份样本'
const exclusion = '作废样本不计入总数'
const request = '采样和验收方共用实验工作台，' + [link, limit, exclusion].join('，')
const checks = ['录入后显示样本', '报告显示总数']

async function phases(extra: string[], flow = link, instruction = request, shape = 'platform') {
  const calls: string[] = []
  const steps = ['采样', '核对', '出报告']
  const blueprint = { goal: request, storage: flow, steps, checks: [...checks, ...extra], limits: [], questions: [],
    architecture: { audience: '采样和验收方', modules: steps, flow, ai: null, recovery: '保留输入重试' } }
  await designProduct({ kind: 'plan', original: request, instruction, current: null }, async (_, _schema, _effort, stage) => {
    calls.push(stage)
    return JSON.stringify({ title: '实验工作台', notes: '核对样本', blueprint, ...(stage === 'discovery' ? { shape } : {}) })
  })
  return calls
}

test('目标复述不能替代边界、排除规则或关联键，复核仍漏项也只执行一次', async () => {
  const review = ['discovery', 'design']
  assert.deepEqual(await phases([exclusion, '报告最多12页']), review)
  assert.deepEqual(await phases([exclusion, '每批至少12份样本']), review)
  assert.deepEqual(await phases([limit, '作废样本计入总数']), review)
  assert.deepEqual(await phases([limit, exclusion], '样本关联报告'), review)
})

test('完整、明确删减和单一工具无需追加复核', async () => {
  const once = ['discovery']
  assert.deepEqual(await phases([limit, exclusion]), once)
  assert.deepEqual(await phases([exclusion], link, request + '。去掉每批最多12份样本。'), once)
  assert.deepEqual(await phases([], link, '单页计数器，最多12次', 'focused'), once)
})
