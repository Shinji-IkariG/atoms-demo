import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import { validateFiles } from '../server/validate.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const description = '库存、商品与订单联动的店铺管理工作台'
const brief: AgentBrief = { original:description, instruction:description, kind:'build', current:null, plan:description }
const draft = { title:seed.title, notes:seed.notes, shape:'platform', blueprint:{ ...seed.blueprint,
  steps:['登记'], questions:[{question:'如何执行？',choices:['手动','仅记录']}] } }
const issue = { issues:[{priority:'must',risk:'handoff',checkpoint:1,gap:'查看记录不完整',change:'补上记录入口'}] }
const patch = { edits:[{file:'css',find:'38rem',replace:'43rem'}] }
const repaired = [seed, issue, patch, {issues:[]}]
const hard = JOB_TIMEOUT - 3_000
const cutoff = hard - 20_000

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis:['setTimeout','Date'], now:0 })
  const tick = (ms: number) => t.mock.timers.tick(ms)
  const ctrl = new AbortController()
  const budget = generationBudget(ctrl.signal, () => Date.now())
  const calls: BuildPhase[] = []
  async function generate(reply:(index:number, signal:AbortSignal)=>unknown, input=brief) {
    const result = await createProduct(input, (_prompt,_schema,_effort,phase) =>
      budget.run(phase, async signal => {
        calls.push(phase)
        return JSON.stringify(await reply(calls.length-1, signal))
      }), budget.signal)
    budget.check()
    return result
  }
  return { tick, ctrl, budget, calls, generate }
}

test('a 250s build can still finish review, correction and reassessment', async t => {
  const f = fixture(t)
  const result = await f.generate(i => {
    f.tick([250_000,45_000,60_000,40_000][i]!)
    return repaired[i]
  })
  assert.deepEqual(f.calls, ['compose','review','repair','review'])
  assert.ok('files' in result)
  assert.match(result.files.css, /43rem/)
  assert.doesNotMatch(result.notes, /时间不足/)
})

test('a validated build with less than one review turn left starts no extra SDK call', async t => {
  const f = fixture(t)
  const result = await f.generate(() => { f.tick(cutoff - 9_999); return seed })
  assert.deepEqual(f.calls, ['compose'])
  assert.ok('files' in result)
  assert.deepEqual(result.files, seed.files)
  assert.match(result.notes, /时间不足.*独立复核/)
})

for (const [index,label] of ['review','correction','reassessment'].entries()) {
  test('one shared deadline interrupts '+label+' and awaits SDK cleanup before returning the original', async t => {
    const f = fixture(t)
    const entered = Promise.withResolvers<AbortSignal>()
    const cleanup = Promise.withResolvers<void>()
    let settled = false
    const result = f.generate(async (i, signal) => {
      if (i === index+1) {
        entered.resolve(signal)
        await cleanup.promise
        if (index !== 1) throw Error('SDK stopped')
        // SDKs can also deliver output even after cancellation; discard it.
      } else f.tick(i === 0 ? 250_000 : 45_000)
      return repaired[i]
    }).finally(() => { settled = true })
    const signal = await entered.promise
    const deadline = label === 'correction' ? cutoff - 10_000 : cutoff
    f.tick(deadline - Date.now() - 1)
    assert.equal(signal.aborted, false)
    f.tick(1)
    assert.equal(signal.aborted, true)
    assert.equal(f.budget.signal.aborted, false)
    await new Promise<void>(resolve => setImmediate(resolve))
    assert.equal(settled, false)
    f.tick(5_000)
    cleanup.resolve()
    const product = await result
    assert.ok('files' in product)
    assert.deepEqual(product.files, seed.files)
    assert.match(product.notes, /时间不足/)
    assert.deepEqual(f.calls, ['compose','review','repair','review'].slice(0,index+2))
    assert.ok(hard - Date.now() >= 10_000)
  })
}

for (const reason of ['cancel','cancel during cleanup','hard timeout']) {
  test(reason+' overrides any fallback', async t => {
    const f = fixture(t)
    let child: AbortSignal | undefined
    await assert.rejects(f.generate((i,signal) => {
      if (i === 0) return seed
      child = signal
      if (reason !== 'cancel') f.tick(cutoff)
      if (reason === 'hard timeout') f.tick(hard - cutoff)
      else f.ctrl.abort()
      return {issues:[]}
    }), {name:reason === 'hard timeout' ? 'TimeoutError' : 'AbortError'})
    assert.deepEqual(f.calls, ['compose','review'])
    assert.equal(child?.aborted, true)
    assert.equal(f.budget.signal.aborted, true)
  })
}

const broken = {...seed,files:{...seed.files,js:seed.files.js+'\nconst extra = ;'}}
test('a mandatory syntax repair keeps its full budget; only validated repaired code can survive', async t => {
  const f = fixture(t)
  const result = await f.generate(i => {
    if (i === 0) { f.tick(cutoff); return broken }
    f.tick(1_000)
    return {edits:[{file:'js',find:'const extra = ;',replace:'const extra = 1;'}]}
  })
  assert.deepEqual(f.calls, ['compose','repair'])
  assert.ok('files' in result)
  validateFiles(result.files, result.blueprint?.architecture)
  assert.match(result.files.js,/const extra = 1;/)
  assert.match(result.notes,/时间不足/)
})

test('budget pressure never permits a malformed initial build or invalid repair', async t => {
  const f = fixture(t)
  await assert.rejects(f.generate(i => {
    if (i === 0) { f.tick(cutoff); return broken }
    return patch
  }), /Unusable product/)
  assert.deepEqual(f.calls, ['compose','repair'])
})

test('only an optional second design can return the draft with all pending choices', async t => {
  const f = fixture(t)
  const result = await f.generate(i => {
    if (i === 0) { f.tick(250_000); return draft }
    f.tick(cutoff - Date.now())
    return {}
  }, {...brief,kind:'plan',plan:undefined})
  assert.deepEqual(f.calls, ['discovery','design'])
  assert.ok(!('files' in result))
  assert.deepEqual(result.blueprint?.questions, draft.blueprint.questions)
  assert.match(result.notes, /时间不足.*批准/)
})

test('a primary studio design still has access to the hard deadline', async t => {
  const f = fixture(t)
  f.tick(cutoff)
  const value = await f.budget.run('design', async signal => {
    assert.equal(signal, f.budget.signal)
    f.tick(1_000)
    return 'ok'
  })
  assert.equal(value, 'ok')
})

test('a late review does not start a correction without enough time left', async t => {
  const f = fixture(t)
  const result = await f.generate(i => {
    if (i === 0) { f.tick(250_000); return seed }
    f.tick(cutoff - Date.now() - 5_000)
    return issue
  })
  assert.deepEqual(f.calls, ['compose','review'])
  assert.ok('files' in result)
  assert.deepEqual(result.files, seed.files)
  assert.match(result.notes, /时间不足/)
})

test('a delayed timer cannot let late SDK output through either deadline', async t => {
  const f = fixture(t)
  const result = await f.generate(i => {
    if (i === 0) return seed
    t.mock.timers.setTime(cutoff)
    return {issues:[]}
  })
  assert.match(result.notes, /时间不足/)
  t.mock.timers.setTime(hard)
  assert.throws(f.budget.check, {name:'TimeoutError'})
})

test('cancelling during second design never returns a proposal', async t => {
  const f = fixture(t)
  await assert.rejects(f.generate(i => {
    if (i === 0) return draft
    f.tick(cutoff)
    f.ctrl.abort()
    return draft
  }, {...brief,kind:'plan',plan:undefined}), {name:'AbortError'})
  assert.deepEqual(f.calls, ['discovery','design'])
})
