import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const instruction = '库存、商品与订单联动的店铺管理工作台'
const count = {priority:'must',checkpoint:1,risk:'calculation',gap:'private 总数不变',change:'扣减后核对合计'}
const save = {...count,checkpoint:2,risk:'persistence',gap:'刷新丢失',change:'保存后重开'}
const patch = {edits:[{file:'css',find:'38rem',replace:'43rem'},
  {file:'js',find:"'已追加'",replace:"'已追加，合计 ' + load().length"},
  {file:'js',find:"el('write').onclick",replace:"showHistory(load().length > 0); el('write').onclick"}]}

async function run(issues:unknown[]) {
  const replies = [seed,{issues:[count,save]},patch,{issues}]
  const calls:string[] = []
  let last = ''
  const result = await createProduct({kind:'build',original:instruction,instruction,current:null,plan:instruction},
    async (prompt,_schema,_effort,phase)=>{
      calls.push(phase)
      last = prompt
      return JSON.stringify(replies.shift())
    },new AbortController().signal)
  assert.deepEqual(calls,['compose','review','repair','review'])
  assert.ok('files' in result)
  return {result,last}
}

test('复审逐条对照初稿、修改稿及原阻断，审查内容只进入不可信数据',async()=>{
  const {last,result} = await run([])
  const rules = last.slice(0,last.lastIndexOf('\n'))
  const payload = JSON.parse(last.slice(rules.length))
  assert.deepEqual(payload.evidence.followup,{before:seed.files,blockers:[count,save]})
  assert.deepEqual(payload.candidate.files,result.files)
  assert.match(result.files.css,/43rem/)
  assert.match(rules,/EACH original must.*before.*candidate.files/)
  assert.match(rules,/uncertain.*must/)
  assert.doesNotMatch(rules,/private 总数/)
})

test('数量下降仍拒绝新增阻断、同类不同问题、不确定修复及降级',async()=>{
  for (const issue of [
    {...save,risk:'isolation'}, {...save,gap:'另一条记录丢失'},
    {...count,change:'尚无法核实'}, {...count,priority:'should'},
  ]) {
    const {result} = await run([issue])
    assert.deepEqual(result.files,seed.files)
    assert.match(result.notes,/仍需核实.*自动修改未采用.*换一组数字/)
    assert.doesNotMatch(result.notes,/private|已修订/)
  }
})
