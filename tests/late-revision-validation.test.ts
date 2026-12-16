import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget, ReviewBudgetExceeded } from '../bridge/review-budget.ts'
import type { BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const { brief, candidate } = reviewCases[3]!
const current = candidate.files
const request = { ...brief, current, instruction: '提交事项时按内容去重' }
const draft = { ...current, css: current.css.replace('38rem', '42rem') }
const find = '[...load(), text]'
const replace = 'load().includes(text) ? load() : [...load(), text]'
const fixed = { ...draft, js: draft.js.replace(find, replace) }
const blocker = JSON.stringify({ issues: [{
  priority: 'must', risk: 'persistence', checkpoint: 1,
  gap: '重复提交会新增两条记录', change: '保存前检查相同内容',
}] })
const hardAt = JOB_TIMEOUT - 3_000
const reviewAt = hardAt - 20_000

for (const scenario of ['short', 'repeat', 'accepted', 'expired', 'cancel', 'timeout'] as const) {
  test('追改修订与再次复核 — ' + scenario, async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
    const parent = new AbortController()
    const budget = generationBudget(parent.signal, Date.now)
    const calls: BuildPhase[] = []
    let reviewed: unknown
    let lastSignal: AbortSignal | undefined
    const result = createProduct(request, (prompt, _, __, phase) => budget.run(phase, async signal => {
      calls.push(phase)
      lastSignal = signal
      if (phase === 'compose') return JSON.stringify({ ...candidate, files: draft, notes: '已通过去重验证' })
      if (phase === 'repair') {
        t.mock.timers.tick(9_999)
        return JSON.stringify({ edits: [{ file: 'js', find, replace }] })
      }
      if (calls.length === 2) {
        // One millisecond less than two full turns must prevent the repair.
        t.mock.timers.tick(reviewAt - 20_000 + Number(scenario === 'short'))
        return blocker
      }
      reviewed = JSON.parse(prompt.split('\n').at(-1)!).candidate.files
      if (scenario === 'expired') t.mock.timers.tick(10_001)
      if (scenario === 'cancel') parent.abort()
      if (scenario === 'timeout') t.mock.timers.setTime(hardAt)
      return scenario === 'repeat' ? blocker : '{"issues":[]}'
    }), budget.signal)

    if (scenario === 'cancel' || scenario === 'timeout') {
      await assert.rejects(result, { name: scenario === 'cancel' ? 'AbortError' : 'TimeoutError' })
      assert.equal(lastSignal?.reason, budget.signal.reason)
      assert.ok(budget.signal.aborted)
    } else {
      const built = await result
      budget.check()
      assert.ok('files' in built)
      assert.deepEqual(built.files, scenario === 'accepted' ? fixed : draft)
      if (scenario !== 'accepted') {
        assert.match(built.notes, scenario === 'repeat' ? /自动修改未采用/ : /时间不足/)
        assert.match(built.notes, /尚未自动验证.*人工验收第 1 项.*保存后刷新/)
        assert.doesNotMatch(built.notes, /已通过去重验证/)
      }
      if (scenario === 'expired') assert.ok(lastSignal?.reason instanceof ReviewBudgetExceeded)
    }
    assert.deepEqual(calls, scenario === 'short' ? ['compose', 'review'] : ['compose', 'review', 'repair', 'review'])
    if (scenario !== 'short') assert.deepEqual(reviewed, fixed)
  })
}

test('缺少保存逻辑且修复后仍有语法错误时，不得以时间不足为由交付', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const budget = generationBudget(new AbortController().signal, Date.now)
  const calls: BuildPhase[] = []
  await assert.rejects(createProduct(request, (_, __, ___, phase) => budget.run(phase, async () => {
    calls.push(phase)
    if (phase === 'compose') {
      t.mock.timers.tick(reviewAt)
      return JSON.stringify({ ...candidate, files: { ...draft, js: 'function save(' } })
    }
    return JSON.stringify({ edits: [{ file: 'js', find: 'function save(', replace: 'function save() {' }] })
  }), budget.signal), /Unusable product/)
  budget.check()
  assert.deepEqual(calls, ['compose', 'repair'])
})
