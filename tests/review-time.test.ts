import assert from 'node:assert/strict'
import test from 'node:test'
import { flagReview } from '../bridge/review-hint.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[2]!.candidate

test('未完成复核时只说明生成时的验证状态', () => {
  const result = flagReview({...seed, notes:'所列步骤通过'}, '独立复核未完成。')
  assert.match(result.notes, /^独立复核未完成。生成时尚未自动验证操作流程。.*人工验收清单/)
  assert.doesNotMatch(result.notes, /通过|操作流程尚未自动验证/)
  assert.deepEqual(result.scenario, seed.scenario)
})

test('生成时说明保留必查风险，超长验收条件整项省略', () => {
  const candidate = {
    ...seed, notes:'沿用上版操作，本次改动请手动核对。',
    blueprint:{...seed.blueprint!, checks:['重复保存'.repeat(35) + '不得新增记录', '核对合计']},
  }
  const issue = {priority:'must', checkpoint:1, risk:'persistence', gap:'内部分析', change:'内部建议'} as const
  const {notes} = flagReview(candidate, '本版已修订，仍有操作待核实。', [
    {...issue, priority:'should', risk:'recovery'},
    issue,
    {...issue, checkpoint:2, risk:'calculation'},
  ])
  assert.match(notes, /生成时尚未自动验证操作流程。沿用上版操作.*人工验收第 1 项.*保存后刷新.*第2项数值计算/)
  assert.doesNotMatch(notes, /内部|重试|重复保存/)
  assert.ok(notes.length <= 180)
})
