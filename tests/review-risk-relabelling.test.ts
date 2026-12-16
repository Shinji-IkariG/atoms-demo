import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const instruction = '交班工作台，录入和查阅两个模块联动'
const blocker = {priority:'must',risk:'persistence',checkpoint:1,gap:'刷新后记录消失',change:'保存记录并在重开时读取'}
const patch = {edits:[{file:'css',find:'38rem',replace:'43rem'}]}

async function followup(labels:Partial<typeof blocker>, repair=patch) {
  const replies = [seed,{issues:[blocker]},repair,{issues:[{...blocker,...labels,priority:'should'}]}]
  const phases:string[] = []
  const result = await createProduct({kind:'build',original:instruction,instruction,current:null,plan:instruction},
    async (_prompt,_schema,_effort,phase)=>{
      phases.push(phase)
      return JSON.stringify(replies.shift())
    },new AbortController().signal)
  assert.deepEqual(phases,['compose','review','repair','review'])
  assert.ok('files' in result)
  return result
}

for (const labels of [{checkpoint:0},{risk:'outcome'},{checkpoint:0,risk:'outcome'}]) {
  test('相同阻断降级后保留初稿和提示 ' + JSON.stringify(labels),async()=>{
    const result = await followup(labels)
    assert.deepEqual(result.files,seed.files)
    assert.match(result.notes,/仍需核实.*自动修改未采用/)
  })
}

test('仅风险或检查点相同的其他轻微建议允许采纳修订',async()=>{
  for (const labels of [{checkpoint:0},{risk:'outcome'}]) {
    const result = await followup({...labels,gap:'保存时间显示过长',change:'缩短日期格式'}, {edits:[...patch.edits,{file:'js',find:"el('write').onclick",replace:"showHistory(load().length > 0); el('write').onclick"}]})
    assert.equal(result.files.css,seed.files.css.replace('38rem','43rem'))
    assert.doesNotMatch(result.notes,/仍需核实/)
  }
})
