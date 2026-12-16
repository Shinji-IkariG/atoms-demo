import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'

const once = ['discovery']
const review = [...once, 'design']

async function phases(rule: string, checks: string[], focused = false) {
  const instruction = focused ? rule : '申请登记、材料核对和审批共用台账。' + rule
  const steps = ['申请登记', '材料核对', '审批']
  const blueprint = { goal: instruction, steps, storage: '保存申请和材料', checks: ['登记后显示申请', ...checks],
    questions: [], limits: [], architecture: { audience: '申请人', modules: steps, flow: steps.join('到'),
      ai: null, recovery: '保留材料重试' } }
  const calls: string[] = []
  await designProduct({ kind: 'plan', original: instruction, instruction, current: null }, async (_, _schema, _effort, phase) => {
    calls.push(phase)
    return JSON.stringify({ title: '申请台账', notes: '核对材料', blueprint,
      ...(phase === 'discovery' ? { shape: focused ? 'focused' : 'platform' } : {}) })
  })
  return calls
}

test('全角数字和大小写归一后仍需匹配数值对应的对象', async () => {
  const rule = '验收目标：每次申请最多１２份附件；Acceptance Criteria：At MOST 8 Files'
  assert.deepEqual(await phases(rule, ['每次申请最多12份附件', 'at most 8 FILES']), once)
  assert.deepEqual(await phases(rule, ['每次申请最多12份报告', 'at most 8 files']), review)
  assert.deepEqual(await phases(rule, ['每次申请最多12份附件', 'at most 8 users']), review)
  assert.deepEqual(await phases('验收目标：申请金额超过500时提醒', ['申请余额超过500时提醒']), review)
})

test('审批条件须共同约束同一操作', async () => {
  const rule = '金额超过500元，材料齐全，才能审批'
  assert.deepEqual(await phases(rule, ['金额超过500元', '材料齐全才能审批']), review)
  assert.deepEqual(await phases(rule, ['金额超过500元且材料齐全才能审批']), once)
  assert.deepEqual(await phases(rule, ['金额超过500元或材料齐全才能审批']), review)
})

test('保留有效验收目标，尊重明确删减及轻工具路由', async () => {
  const rule = '验收目标：审批后显示7条记录'
  assert.deepEqual(await phases(rule, ['审批后显示记录']), review)
  assert.deepEqual(await phases(rule + '。删除审批后显示7条记录。', ['审批后显示记录']), once)
  assert.deepEqual(await phases('单页计数器，最多8次', ['显示计数'], true), once)
})
