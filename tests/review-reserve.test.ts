import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget, ReviewBudgetExceeded } from '../bridge/review-budget.ts'
import type { BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const reviewAt = JOB_TIMEOUT - 3_000 - 20_000
const correctionAt = reviewAt - 10_000
const seed = reviewCases[3]!.candidate
const description = '库存、商品与订单联动的店铺管理工作台'

for (const timing of ['completed', 'aborted', 'late'] as const) {
  test('correction at the reserved review boundary: ' + timing, async t => {
    t.mock.timers.enable({ apis:['setTimeout','Date'], now:0 })
    const budget = generationBudget(new AbortController().signal, Date.now)
    const calls: BuildPhase[] = []
    let correction: AbortSignal | undefined
    const result = await createProduct({
      original:description, instruction:description, kind:'build', current:null, plan:description,
    }, (_prompt, _schema, _effort, phase) => budget.run(phase, async signal => {
      calls.push(phase)
      if (phase === 'compose') return JSON.stringify(seed)
      if (phase === 'repair') {
        correction = signal
        if (timing === 'aborted') {
          t.mock.timers.tick(10_000)
        } else {
          // Simulate SDK completion before a pending timer callback runs.
          t.mock.timers.setTime(correctionAt + (timing === 'late' ? 1 : 0))
        }
        return JSON.stringify({ edits:[{ file:'css', find:'38rem', replace:'43rem' }] })
      }
      if (calls.length === 2) {
        t.mock.timers.tick(correctionAt - 10_000)
        return JSON.stringify({ issues:[{ priority:'must', risk:'handoff', checkpoint:1,
          gap:'查看记录不完整', change:'补上记录入口' }] })
      }
      t.mock.timers.tick(9_999)
      return JSON.stringify({ issues:[] })
    }), budget.signal)
    assert.ok('files' in result)
    budget.check()
    assert.ok(correction)
    if (timing === 'aborted') assert.ok(correction.reason instanceof ReviewBudgetExceeded)
    else assert.equal(correction.aborted, false)
    if (timing === 'completed') {
      assert.deepEqual(calls, ['compose','review','repair','review'])
      assert.match(result.files.css, /43rem/)
    } else {
      assert.deepEqual(calls, ['compose','review','repair'])
      assert.deepEqual(result.files, seed.files)
      assert.match(result.notes, /时间不足.*人工验收第 1 项/)
    }
  })
}
