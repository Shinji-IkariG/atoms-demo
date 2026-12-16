import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { needsRevisionReview } from '../bridge/revision-risk.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const { brief, candidate } = reviewCases[3]!
const current = candidate.files
const changed = { ...candidate, files: { ...current,
  js: current.js.replace('[...load(), text]', 'load().includes(text) ? load() : [...load(), text]'),
} }

const review = [
  '纠正一笔已入账的支出',
  '允许修改已确认的记录',
  '把上一笔数量从 3 改为 5',
  '更正一条考勤记录',
  '重算本月余额',
  '按实际明细重新统计总数',
  '撤销后把额度还回去',
  '纠正一笔后恢复额度',
  '取消订单时释放库存',
  '连点两下也只能记一笔',
  '失败后重试不要重复扣款',
  '同一笔再提交也别算两次',
  'Correct a posted payment',
  'Edit the last transaction amount',
  'Recompute the remaining balance',
  'Undo a booking and restore capacity',
  'Retry without charging twice',
  'Deduplicate submissions on retry',
  'Double clicks should only count once',
  'Change the label, then recalculate totals',
]
const composeOnly = [
  '只改更正记录按钮的文案',
  '撤销按钮换成蓝色',
  '把静态指标总数改成 42',
  '修改首页数字',
  '给余额增加千分位',
  '无需重算余额',
  'Change the color of the retry button',
  'Correct a typo in the heading',
  'Change the static revenue metric to 300',
  'Sort records by amount',
]

for (const instruction of [...review, ...composeOnly]) {
  test(instruction, async () => {
    const input = { ...brief, instruction, current }
    const expected = review.includes(instruction)
    const phases: string[] = []
    const result = await createProduct(input, async (_, __, ___, stage) => {
      phases.push(stage)
      return stage === 'review' ? '{"issues":[]}' : JSON.stringify(changed)
    }, new AbortController().signal)
    assert.ok('files' in result)
    assert.deepEqual(phases, expected ? ['compose', 'review'] : ['compose'])
    assert.equal(needsRevisionReview(input), expected)
  })
}
