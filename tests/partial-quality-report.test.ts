import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { ReviewBudgetExceeded } from '../bridge/review-budget.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

// This scenario checks the first click count only, not capacity or promotion.
const seed = reviewCases[2]!.candidate
const instruction = '课程报名、余位计算与候补递补联动的管理工作台'
const count = {priority:'must',risk:'calculation',checkpoint:1,gap:'private gap',change:'private prompt'}
const promote = {...count,risk:'handoff',checkpoint:2}
const review = {issues:[count,promote]}
const patch = {edits:[{file:'css',find:'38rem',replace:'43rem'}]}
const timeout = new ReviewBudgetExceeded('private timeout')

async function build(phases:string[], ...responses:unknown[]) {
  const calls:string[] = []
  const replies = [{...seed,notes:'全部通过，已完成自动验证。'}, ...responses]
  const result = await createProduct({kind:'build',original:instruction,instruction,current:null,plan:instruction},
    async (_prompt,_schema,_effort,phase)=>{
      calls.push(phase)
      const reply = replies.shift()
      if (reply instanceof Error) throw reply
      return JSON.stringify(reply)
    },new AbortController().signal)
  assert.deepEqual(calls,['compose',...phases])
  assert.ok('files' in result)
  assert.ok(result.notes.length <= 180)
  assert.match(result.notes,/尚未自动验证/)
  assert.doesNotMatch(result.notes,/private|通过|已完成自动验证/)
  return result
}

test('部分修订只披露仍待核实的候补步骤',async()=>{
  const result = await build(['review','repair','review'],review,{edits:[
    ...patch.edits,
    {file:'js',find:'box.onchange = () => {',replace:"box.onchange = () => { document.getElementById('seats').textContent = document.querySelector('input:checked') ? '0' : '1';"},
  ]},{issues:[promote]})
  assert.match(result.files.css,/43rem/)
  assert.match(result.notes,/已修订.*人工验收第 2 项.*第二人候补后可递补/)
  assert.doesNotMatch(result.notes,/余位变为零/)
})

test('修订失败或复审超时保留初稿并披露两处缺口',async()=>{
  for (const result of [
    await build(['review','repair'],review,new Error('private error')),
    await build(['review','repair','review'],review,patch,timeout),
  ]) {
    assert.deepEqual(result.files,seed.files)
    assert.match(result.notes,/保留.*首人报名余位变为零.*第2项跨步骤衔接/)
  }
})

test('首审超时不把拟定操作当作执行结果',async()=>{
  const result = await build(['review'],timeout)
  assert.match(result.notes,/时间不足.*独立复核未完成.*人工验收清单/)
})
