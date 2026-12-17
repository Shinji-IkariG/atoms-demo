import assert from 'node:assert/strict'
import test from 'node:test'
import { mergePriorFeedback } from '../web/src/revision.ts'

test('只合并最长的相邻非空整行', () => {
  assert.equal(mergePriorFeedback('', '甲\n乙'), '甲\n乙')
  assert.equal(mergePriorFeedback('调整表格\n库存低于七件标红', '库存低于七件标红\n出库登记批号'),
    '调整表格\n库存低于七件标红\n出库登记批号')
  assert.equal(mergePriorFeedback('前\n甲\n乙\n甲', '甲\n乙\n甲\n后'), '前\n甲\n乙\n甲\n后')
  assert.equal(mergePriorFeedback('甲\n乙', '甲\n乙\n丙'), '甲\n乙\n丙')
})

test('保留子串、空白差异、分段和不相邻的重复', () => {
  for (const current of ['前甲', '甲 ', ' 甲', '甲\n', '甲\n其他', '甲\n\n乙']) {
    const prior = '甲\n\n乙\n后'
    assert.equal(mergePriorFeedback(current, prior), current + '\n' + prior)
  }
  assert.equal(mergePriorFeedback('甲\n乙\n甲', '甲\n乙\n后'), '甲\n乙\n甲\n乙\n后')
})
