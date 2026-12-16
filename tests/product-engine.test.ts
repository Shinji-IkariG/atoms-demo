import test from 'node:test'
import assert from 'node:assert/strict'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { createProduct } from '../bridge/product.ts'
import { readComposition } from '../bridge/studio/compile.ts'
import { reviewCases } from './fixtures/product-reviews.ts'
import { validateFiles } from '../server/validate.ts'

const seed = reviewCases[3]!.candidate
const design = {title:seed.title,notes:seed.notes,blueprint:seed.blueprint}
const description = '库存、商品与订单联动的店铺管理工作台'
const complex:AgentBrief = {original:description,instruction:description,kind:'build',current:null,plan:description}
const content = '按品牌建多客户内容库，手写文章和脚本，审核后加入日历，记录待办，所有材料手工录入。'
const approved:AgentBrief={original:content,instruction:content,kind:'build',current:null,plan:content}
const selection={studio:{
  title:'溪桥编辑室',subtitle:'从稿件到渠道日历',entity:'客户',focus:'多位客户的内容管理',topics:['读者提问'],channels:['月刊'],
  formats:[{id:'article',label:'专栏',hint:'观点与论据',instruction:'写作专栏'},{id:'script',label:'解说脚本',hint:'分场与镜头',instruction:'以口播为主'}],
  ai:false, calendar:true, insights:false,accent:'#125548',
},topicsDesk:true}
const fixture=(outputs:unknown[])=>{
  const called:BuildPhase[]=[],phases:BuildPhase[]=[]
  let index=0
  return {
    called,phases,
    generate:(brief:AgentBrief,signal=new AbortController().signal)=>createProduct(brief,
      async(prompt,schema,effort,phase)=>{
        called.push(phase)
        assert.ok(prompt && schema && effort)
        const output=outputs[index++]
        if(output===undefined) throw Error('extra call')
        return JSON.stringify(output)
      },signal,phase=>phases.push(phase)),
  }
}
test('simple requests neither expand scope nor spend a review turn',async()=>{
  const f=fixture([reviewCases[0]!.candidate])
  const result=await f.generate(reviewCases[0]!.brief)
  assert.ok('files' in result)
  assert.deepEqual(f.called,['compose'])
})
test('an incomplete platform proposal gets a second design pass, not code or silent approval',async()=>{
  const original={...design,shape:'platform', blueprint:{...design.blueprint,steps:['登记'],questions:[{question:'如何执行？',choices:['手动','仅记录']}]}}
  const f=fixture([original,design])
  const result=await f.generate({...complex,plan:undefined,kind:'plan'})
  assert.deepEqual(f.called,['discovery','design'])
  assert.ok(!('files' in result))
  assert.deepEqual(result.blueprint?.questions,original.blueprint.questions)
})
test('a complete product plan returns on the first turn and keeps manual approval',async()=>{
  const b={...design.blueprint,steps:['登记','处理','完成'],checks:['确认数量','确认责任人'],architecture:{...design.blueprint!.architecture,modules:['登记','派发','关闭']}}
  const f=fixture([{...design,shape:'platform',blueprint:b}])
  const result=await f.generate({...complex,plan:undefined,kind:'plan'})
  assert.ok(!('files' in result))
  assert.deepEqual(f.called,['discovery'])
})
test('approved editorial work is compiled only from selected responsibilities',async()=>{
  const f=fixture([selection])
  const result=await f.generate(approved)
  assert.ok('files' in result)
  assert.deepEqual(f.called,['design'])
  assert.deepEqual(f.phases,['design','compose','review'])
  assert.deepEqual(readComposition(result.files),selection)
  assert.ok(result.files.js.includes('function topics(s)'))
  assert.ok(!result.files.js.includes('window.appAI.generate'))
  assert.ok(!result.files.js.includes('function insights(s)'))
  const next=fixture([{...selection,studio:{...selection.studio,accent:'#125376'}}])
  const edited=await next.generate({...approved,plan:undefined,current:result.files,instruction:'只改成蓝色'})
  assert.ok('files' in edited)
  assert.equal(readComposition(edited.files)?.studio.accent,'#125376')
  assert.equal(edited.files.html,result.files.html)
  assert.deepEqual(next.called,['design'])
})
const issue={priority:'must',gap:'查看记录不完整',change:'补上记录入口'}
test('independent reviewer can trigger one bounded verified correction and reassessment',async()=>{
  const patch={edits:[{file:'css',find:'38rem',replace:'43rem'}]}
  const f=fixture([seed,{issues:[issue]},patch,{issues:[]}])
  const result=await f.generate(complex)
  assert.ok('files' in result)
  validateFiles(result.files,result.blueprint?.architecture)
  assert.match(result.files.css,/43rem/)
  assert.deepEqual(f.called,['compose','review','repair','review'])
  assert.deepEqual(f.phases,f.called)
})
test('failed targeted replacement preserves the initial source and warns the user',async()=>{
  const f=fixture([seed,{issues:[issue]},{edits:[{file:'html',find:'unknownAnchor',replace:'X'}]}])
  const result=await f.generate(complex)
  assert.ok('files' in result)
  assert.deepEqual(result.files,seed.files)
  assert.match(result.notes,/待解决/)
  assert.deepEqual(f.called,['compose','review','repair'])
})
test('explicitly declined composition falls back to custom implementation',async()=>{
  const f=fixture([{studio:null,topicsDesk:false},seed,{issues:[]}])
  const result=await f.generate(approved)
  assert.ok('files' in result)
  assert.deepEqual(f.called,['design','compose','review'])
  assert.equal(readComposition(result.files),null)
})
test('a prior abort never starts a generation',async()=>{
  const f=fixture([])
  await assert.rejects(f.generate(approved, AbortSignal.abort()),{name:'AbortError'})
  assert.deepEqual(f.called,[])
})
test('a cancellation after the emit never reaches the review or publication stage',async()=>{
  const ctrl=new AbortController()
  let n=0
  await assert.rejects(createProduct(complex,async()=>{n++;ctrl.abort();return JSON.stringify(seed)},ctrl.signal),{name:'AbortError'})
  assert.equal(n,1)
})
