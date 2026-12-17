import test from 'node:test'
import assert from 'node:assert/strict'
import { createProduct, productProgress } from '../bridge/product.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const goal='库存、商品与订单联动的店铺管理工作台'
const brief:AgentBrief={kind:'plan',instruction:goal,original:goal,current:null}
const modules=['商品目录','库存明细','订单管理']
const plan={title:'小店工作台',notes:'核对库存联动',blueprint:{
  goal, steps:['登记商品与库存','创建订单','订单确认后扣减库存'],
  checks:['订单确认后库存正确','库存不足拒绝下单'],storage:'本地保存商品与订单',limits:[],questions:[],
  architecture:{audience:'店员',modules,flow:'按商品建立订单，确认后联动更新库存',ai:null,
    recovery:'数量超出库存时提示并保留订单草稿'},
}}
const discovery=[{type:'started'},{type:'phase',phase:'discovery'}]

function fixture(outputs:unknown[], cancelAt?:BuildPhase) {
  const messages:unknown[]=[], calls:BuildPhase[]=[]
  const progress=productProgress(message=>messages.push(message))
  const controller=new AbortController()
  const run=(input=brief)=>createProduct(input,async(_prompt,_schema,_effort,phase,signal)=>{
    calls.push(phase)
    if (cancelAt===phase) controller.abort()
    progress.start(signal)
    signal.throwIfAborted()
    return JSON.stringify(outputs[calls.length-1])
  },controller.signal,progress.notify)
  return {run,messages,calls}
}

test('only design carries the normalized discovery summary, once, before the reviewed result',async()=>{
  const draft={...plan,shape:'linked',blueprint:{...plan.blueprint,goal:'  草案目标  ',
    architecture:{...plan.blueprint.architecture,modules:['  草案模块  ']}}}
  const f=fixture([draft,plan])
  assert.deepEqual(await f.run(),plan)
  assert.deepEqual(f.calls,['discovery','design'])
  assert.deepEqual(f.messages,[...discovery,{type:'phase',phase:'design',
    planPreview:{goal:'草案目标',modules:['草案模块']}}])
})

test('single-turn planning and direct builds keep phase-only messages',async()=>{
  const f=fixture([{...plan,shape:'platform'}])
  await f.run()
  assert.deepEqual(f.calls,['discovery'])
  assert.deepEqual(f.messages,discovery)
  const {candidate,brief:build}=reviewCases[0]!
  const direct=fixture([candidate])
  await direct.run(build)
  assert.deepEqual(direct.messages,[{type:'started'},{type:'phase',phase:'compose'}])
})

test('invalid discovery and cancellation before startup cannot reveal a draft',async()=>{
  const invalid=fixture([{...plan,shape:'linked',blueprint:{...plan.blueprint,goal:' '}}])
  await assert.rejects(invalid.run(),/Invalid planning response/)
  assert.deepEqual(invalid.messages,discovery)
  const cancelled=fixture([{...plan,shape:'linked'}],'discovery')
  await assert.rejects(cancelled.run(),{name:'AbortError'})
  assert.deepEqual(cancelled.messages,[])
})
