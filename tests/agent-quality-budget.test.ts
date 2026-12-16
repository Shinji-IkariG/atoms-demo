import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import type { BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const cutoff = JOB_TIMEOUT - 3_000 - 20_000
const seed = reviewCases[3]!.candidate
const issue = { priority:'must', risk:'calculation', checkpoint:1, gap:'合计未更新', change:'重算合计' }
const patch = { edits:[{ file:'css', find:'38rem', replace:'43rem' }, {file:'js',find:"'已追加'",replace:"'已追加，合计 ' + load().length"}] }
const clear = { issues:[] }

function start(instruction:string, composed:Promise<void>, assess: (signal:AbortSignal) => Promise<unknown>) {
  const budget = generationBudget(new AbortController().signal, Date.now)
  const calls:BuildPhase[] = []
  const efforts:string[] = []
  const draft = { ...seed, blueprint:{ ...seed.blueprint!, goal:instruction } }
  const result = createProduct({ kind:'build', original:instruction, instruction, plan:instruction, current:null },
    (_prompt,_schema,effort,phase) => budget.run(phase, async signal => {
      calls.push(phase)
      efforts.push(effort)
      if (phase === 'compose') {
        await composed
        return JSON.stringify(draft)
      }
      if (phase === 'repair') return JSON.stringify(patch)
      return JSON.stringify(await assess(signal))
    }), budget.signal).then(value => {
      budget.check()
      assert.ok('files' in value)
      return value
    })
  return { calls, efforts, result }
}

for (const request of [
  '商品批量出入库，库存联动，重复提交不能重复扣减。',
  '按场次签到，补签更正后同步更新出勤人数。',
]) {
  test(request + '并发生成后各自按剩余时间决定复核和修订', { timeout:2000 }, async t => {
    t.mock.timers.enable({ apis:['Date','setTimeout'], now:0 })
    const composed = Promise.withResolvers<void>()
    const blocked = Promise.withResolvers<AbortSignal>()
    const exhausted = start(request, composed.promise, async () => clear)
    t.mock.timers.tick(1)
    const one = start(request, composed.promise, async signal => {
      blocked.resolve(signal)
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once:true }))
      return clear
    })
    t.mock.timers.tick(20_000)
    const followup = Promise.withResolvers<AbortSignal>()
    const finish = Promise.withResolvers<void>()
    let first = true
    const full = start(request, composed.promise, async signal => {
      if (first) {
        first = false
        return { issues:[issue] }
      }
      followup.resolve(signal)
      await finish.promise
      return clear
    })
    // Release all drafts together with 9,999 / 10,000 / 30,000 ms left.
    t.mock.timers.tick(cutoff - 30_000)
    composed.resolve()
    const skipped = await exhausted.result
    assert.deepEqual(exhausted.calls,['compose'])
    assert.match(skipped.notes,/时间不足.*独立复核未完成/)
    assert.deepEqual(skipped.files,seed.files)
    const [initial,recheck] = await Promise.all([blocked.promise,followup.promise])
    t.mock.timers.tick(9_999)
    assert.equal(initial.aborted,false)
    t.mock.timers.tick(1)
    assert.equal(initial.aborted,true)
    assert.equal(recheck.aborted,false)
    finish.resolve()
    const [late,accepted] = await Promise.all([one.result,full.result])
    assert.deepEqual(one.calls,['compose','review'])
    assert.deepEqual(late.files,seed.files)
    assert.match(late.notes,/时间不足.*独立复核未完成/)
    assert.doesNotMatch(late.notes,/已通过|已修订/)
    assert.deepEqual(full.calls,['compose','review','repair','review'])
    assert.match(accepted.files.css,/43rem/)
    assert.equal(accepted.notes,seed.notes)
  })
}

test('简单换算即使时间充裕也只用一次低开销生成', async () => {
  const job = start('摄氏度转华氏度的小工具', Promise.resolve(), async () => clear)
  await job.result
  assert.deepEqual(job.calls,['compose'])
  assert.deepEqual(job.efforts,['low'])
})

for (const request of [
  '批量出入库，防止重复扣减并重算结存',
  '补签更正后重算到场人数，避免重复计数',
  '重复提交不能二次扣款',
  '批量导入流水，按编号去重',
  'Batch stock movements and reconcile balances',
  'Correct check-ins and recalculate headcount',
  'Never charge twice on retry',
]) {
  test(request + '也应独立复核', async () => {
    const job = start(request, Promise.resolve(), async () => clear)
    await job.result
    assert.deepEqual(job.calls,['compose','review'])
  })
}

test('仅够首轮复核时保留计算问题和人工验收提示', async t => {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:0 })
  const job = start('商品批量出入库，库存联动。', Promise.resolve(), async () => ({ issues:[issue] }))
  t.mock.timers.tick(cutoff - 10_000)
  const result = await job.result
  assert.deepEqual(job.calls,['compose','review'])
  assert.deepEqual(result.files,seed.files)
  assert.match(result.notes,/时间不足.*人工验收第 1 项.*明细和合计/)
  assert.doesNotMatch(result.notes,/已通过|已修订/)
})

for (const request of [
  '批量换算温度',
  '批量文本去重',
  '签到表筛选和导出',
  '点击加减按钮重算合计',
  '批量出入库防重扣，只保留库存列表',
  'Batch resize images',
  'Remove duplicate lines',
  'Show refund history',
  'Recalculate totals when a slider moves',
]) {
  test(request + '保持低开销', async () => {
    const job = start(request, Promise.resolve(), async () => clear)
    await job.result
    assert.deepEqual(job.calls,['compose'])
    assert.deepEqual(job.efforts,['low'])
  })
}
