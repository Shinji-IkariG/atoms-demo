import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { schemaFor } from '../bridge/prompt.ts'
import { ReviewBudgetExceeded } from '../bridge/review-budget.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const instruction = '退席时让排头递补'
const fresh:AgentBrief = {kind:'build',original:instruction,instruction,current:null}
const must = {issues:[{priority:'must',risk:'handoff',checkpoint:1,gap:'记录不完整',change:'补全记录'}]}
const patch = {edits:[{file:'css',find:'38rem',replace:'43rem'}]}
const clear = {issues:[]}

async function run(effect:unknown, replies:unknown[]=[], brief=fresh) {
  const calls:BuildPhase[]=[]
  const prompts:string[]=[]
  const schemas:object[]=[]
  const outputs=[{...seed,changesLinkedRecords:effect},...replies]
  const result=await createProduct(brief,async(prompt,schema,_effort,stage)=>{
    calls.push(stage)
    prompts.push(prompt)
    schemas.push(schema)
    const output=outputs.shift()
    if (output instanceof Error) throw output
    return JSON.stringify(output)
  },new AbortController().signal)
  assert.ok('files' in result)
  assert.ok(!('changesLinkedRecords' in result))
  return {calls,prompts,schemas,result}
}

test('fresh builds request a private boolean and only literal true adds review',async()=>{
  for (const effect of [undefined,false,'true',1]) {
    assert.deepEqual((await run(effect)).calls,['compose'])
  }
  const {calls,prompts,schemas}=await run(true,[clear])
  assert.deepEqual(calls,['compose','review'])
  const base=schemaFor('build')
  assert.ok(!('changesLinkedRecords' in base.properties))
  assert.deepEqual(schemas[0],{...base,required:[...base.required,'changesLinkedRecords'],
    properties:{...base.properties,changesLinkedRecords:{type:'boolean'}}})
  assert.match(prompts[0]!,/single record edit.*read-only exports/)
  assert.doesNotMatch(prompts[1]!,/changesLinkedRecords/)
})

test('false preserves existing consistency review and edits use the public schema',async()=>{
  const text='取消订单后更新库存'
  const existing=await run(false,[clear],{...fresh,original:text,instruction:text})
  assert.deepEqual(existing.calls,['compose','review'])
  const edit=await run(undefined,[],{...fresh,current:seed.files,instruction:'只修改标题颜色'})
  assert.deepEqual(edit.calls,['compose'])
  assert.deepEqual(edit.schemas[0],schemaFor('build'))
  assert.doesNotMatch(edit.prompts[0]!,/changesLinkedRecords/)
})

test('linked changes use verified repair and independent reassessment',async()=>{
  const {calls,result}=await run(true,[must,patch,clear])
  assert.deepEqual(calls,['compose','review','repair','review'])
  assert.match(result.files.css,/43rem/)
})

test('exhausting the review budget after repair retains the draft',async()=>{
  const {calls,result}=await run(true,[must,patch,new ReviewBudgetExceeded()])
  assert.deepEqual(calls,['compose','review','repair','review'])
  assert.deepEqual(result.files,seed.files)
  assert.match(result.notes,/时间不足/)
})

test('single edits and read-only exports need no extra turn',async()=>{
  for (const text of ['修改一条笔记的标题','只读导出名单']) {
    const {calls}=await run(false,[],{...fresh,original:text,instruction:text})
    assert.deepEqual(calls,['compose'])
  }
})

test('planning keeps its own shape signal',async()=>{
  const {title,notes,blueprint}=seed
  const schemas:object[]=[]
  await createProduct({...fresh,kind:'plan'},async(_prompt,schema)=>{
    schemas.push(schema)
    return JSON.stringify({title,notes,blueprint,shape:'focused'})
  },new AbortController().signal)
  assert.match(JSON.stringify(schemas[0]),/"shape"/)
  assert.doesNotMatch(JSON.stringify(schemas),/changesLinkedRecords/)
})
