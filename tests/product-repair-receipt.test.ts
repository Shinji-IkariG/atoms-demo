import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

test('review, repair and reassessment retain page-only receipts and recoverable drafts', async () => {
  const description = '库存、商品与订单联动的店铺管理工作台'
  const replies = [
    reviewCases[3]!.candidate,
    {issues:[{priority:'must',risk:'handoff',checkpoint:1,gap:'查看记录不完整',change:'补上记录入口'}]},
    {edits:[{file:'css',find:'38rem',replace:'43rem'}]},
    {issues:[]},
  ]
  const calls: {phase:string, prompt:string}[] = []
  await createProduct({original:description,instruction:description,kind:'build',current:null,plan:description},
    async (prompt, _schema, _effort, phase) => {
      calls.push({phase,prompt})
      return JSON.stringify(replies.shift())
    }, new AbortController().signal, () => {})
  assert.deepEqual(calls.map(call => call.phase), ['compose','review','repair','review'])
  for (const {prompt,phase} of calls.slice(1)) {
    const rules = prompt.slice(0,prompt.lastIndexOf('\n'))
    assert.equal(rules.match(/appStore\.set true confirms only the current view/g)?.length, 1, phase)
    assert.match(rules, /server confirmation.*fake network retries/)
    assert.match(rules, /host reports online save status/)
    assert.match(rules, /Only on true adopt changes, clear drafts or show success/)
    assert.match(rules, /On false or throw clear stale success, show a visible save error/)
    assert.match(rules, /keep drafts editable and prior records intact, and allow retry/)
    assert.match(rules, /capacity limit and suggest reducing data/)
  }
})
