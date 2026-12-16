import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview, productDepth } from '../bridge/product-depth.ts'

function brief(instruction: string): AgentBrief {
  return { kind: 'build', instruction, original: instruction, current: null }
}

const changes = [
  '林地调查表修正树龄后重新计算样区总数',
  '修正多笔里程，月累计随之变化',
  '泳池登记进场后同步余量',
  '维修页修改设备编号，巡检页显示同一设备编号',
  '发放积分时禁止重复计入，历史页只读',
  'Edit irrigation readings and refresh seasonal totals',
  'Import sightings and deduplicate by observation ID',
  'Correct pulse readings and recompute daily counts',
  'Edit a specimen in the register. Display the same status in the lab.',
  'Reverse duplicate membership debits',
]

const reports = [
  '只读查看采购与库存联动明细',
  '展示积分发放防重说明',
  '统计退款重复提交次数',
  '仅预览批量更正后的总数',
  '更正训练日志，不重算累计',
  '禁止批量导入并更新库存',
  'Read-only report of linked customers and orders',
  'Explain how to undo duplicate debits',
  'Display duplicate refund statistics',
  'Show duplicate transfers by month',
  '列出重复扣款记录',
  '退款流水不去重',
  'Do not import duplicate readings or recompute totals',
  'Correct spelling in selected captions',
  'Search archived records and highlight duplicates',
]

test('writes with shared values, derived totals or retry constraints require review', () => {
  for (const text of changes) assert.equal(needsProductReview(brief(text)), true, text)
})

test('descriptions, exclusions and unrelated edits stay focused through both routes', () => {
  for (const text of reports) {
    assert.equal(productDepth(brief(text)), 'focused', text)
    assert.equal(needsProductReview(brief(text)), false, text)
  }
})

test('approved scope, selection and existing product retain precedence', () => {
  const input = brief(changes[0]!)
  assert.equal(needsProductReview({ ...input, plan: reports[0]! }), false)
  assert.equal(needsProductReview({ ...input, selection: '标题' }), false)
  assert.equal(needsProductReview({ ...input, current: { html: '', css: '', js: '' } }), false)
})
