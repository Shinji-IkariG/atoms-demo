import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const reviewAt = JOB_TIMEOUT - 3_000 - 20_000
const lastStart = reviewAt - 10_000
const seed = reviewCases[3]!.candidate
const scope = '库存、商品与订单联动的店铺管理工作台'
const brief: AgentBrief = { original:scope, instruction:scope, current:null, kind:'build', plan:scope }
const proposal = {
  title:seed.title, notes:seed.notes,
  blueprint:{ ...seed.blueprint, steps:['登记'], questions:[{question:'如何执行？', choices:['手动','仅记录']}] },
}

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:0 })
  const parent = new AbortController()
  const budget = generationBudget(parent.signal, Date.now)
  const calls: BuildPhase[] = []
  const phases: BuildPhase[] = []
  function generate(input: AgentBrief, reply:(phase:BuildPhase)=>unknown, beforeAdmission?:(phase:BuildPhase)=>void) {
    return createProduct(input, async (_, __, ___, phase) => {
      calls.push(phase)
      return JSON.stringify(reply(phase))
    }, {
      ...budget,
      run(phase, execute) {
        beforeAdmission?.(phase)
        return budget.run(phase, execute)
      },
    }, phase => phases.push(phase))
  }
  return { generate, calls, parent, phases }
}

for (const timing of ['short','late failure','on time'] as const) {
  test('慢规划后的方案重拟 — ' + timing, async t => {
    const f = fixture(t)
    const result = await f.generate({...brief, kind:'plan', plan:undefined}, phase => {
      if (phase === 'discovery') {
        t.mock.timers.tick(lastStart + Number(timing === 'short'))
        return {...proposal, shape:'platform'}
      }
      t.mock.timers.setTime(reviewAt - Number(timing === 'on time'))
      if (timing === 'late failure') throw Error('design failed')
      return {...proposal, title:'修订方案'}
    })
    assert.deepEqual(f.phases,f.calls)
    assert.deepEqual(f.calls, timing === 'short' ? ['discovery'] : ['discovery','design'])
    assert.ok(!('files' in result))
    assert.deepEqual(result.blueprint?.questions, proposal.blueprint.questions)
    if (timing === 'on time') {
      assert.equal(result.title, '修订方案')
      assert.doesNotMatch(result.notes, /时间不足/)
    } else {
      assert.equal(result.title, proposal.title)
      assert.match(result.notes, /^时间不足，方案未完成二次复核。请核对后再批准/)
    }
  })
}

test('重拟在截止前失败时保留原始错误', async t => {
  const f = fixture(t)
  const failure = new Error('design failed')
  await assert.rejects(f.generate({...brief, kind:'plan', plan:undefined}, phase => {
    if (phase === 'discovery') {
      t.mock.timers.tick(lastStart)
      return {...proposal, shape:'platform'}
    }
    t.mock.timers.tick(9_999)
    throw failure
  }), error => error === failure)
  assert.deepEqual(f.calls, ['discovery','design'])
})

for (const cancel of [false,true]) {
  test('修订校验后、复评调用前' + (cancel ? '取消请求' : '只剩 9999 毫秒'), async t => {
    const f = fixture(t)
    const interrupted = new Error('request interrupted')
    const result = f.generate(brief, phase => {
      if (phase === 'compose') return {...seed, notes:'已通过全部验证'}
      if (phase === 'repair') {
        t.mock.timers.setTime(lastStart)
        return { edits:[{file:'css', find:'38rem', replace:'43rem'}] }
      }
      return { issues:[{priority:'must', risk:'handoff', checkpoint:1, gap:'记录不完整', change:'补上记录入口'}] }
    }, phase => {
      if (phase === 'review' && f.calls.at(-1) === 'repair') {
        t.mock.timers.tick(1)
        if (cancel) f.parent.abort(interrupted)
      }
    })
    if (cancel) {
      await assert.rejects(result, error => error === interrupted)
    } else {
      const product = await result
      assert.ok('files' in product)
      assert.deepEqual(product.files, seed.files)
      assert.match(product.notes, /复核时间不足.*尚未自动验证.*人工验收第 1 项/)
      assert.doesNotMatch(product.notes, /已通过全部验证/)
    }
    assert.deepEqual(f.phases, ['compose','review','repair'])
    assert.deepEqual(f.calls, ['compose','review','repair'])
  })
}
