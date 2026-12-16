import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview, productDepth } from '../bridge/product-depth.ts'

function brief(instruction: string): AgentBrief {
  return { kind: 'build', instruction, original: instruction, current: null }
}

const flows = [
  '修改仓储记录并查看两页同步更新的库存',
  'Edit warehouse entries and view the same balance in both tabs',
  '取消排班后展示两个视图同步的余量',
  'Cancel a shift then display the same availability on both schedules',
  '读书会撤销报名后显示同一剩余名额',
  'Cancel a book club reservation and show the same count in both views',
]

for (const text of flows) {
  test(text, () => {
    const input = brief(text)
    assert.equal(needsProductReview(input), true)
    assert.equal(needsProductReview({ ...input, current: { html: '', css: '', js: '' } }), false)
  })
}

for (const text of [
  '仓储帮助页说明如何修改记录并查看更新库存的结果',
  'Explain how to edit warehouse entries and show the same balance',
  '只读排班指南：取消后展示两个视图同步的余量',
  'Read-only guide to cancel a shift and display the same availability',
  '读书会撤销报名后显示同一剩余名额的操作说明',
  'Show how to cancel a book club reservation and view the same count',
  'Do not cancel a shift and show the same availability',
  '不取消报名并展示同一人数',
  '修改读书会名称并查看封面',
  'Edit a shift label and preview its color',
]) {
  test(text, () => {
    assert.equal(needsProductReview(brief(text)), false)
    assert.equal(productDepth(brief(text)), 'focused')
  })
}
