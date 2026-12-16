import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { approvedMode } from '../server/approved-mode.ts'
import { readGeneration } from '../server/provider.ts'
import { coverageGaps } from '../bridge/studio/coverage.ts'
import { couldCompose, type Selection } from '../bridge/studio/selection.ts'
import { createProduct } from '../bridge/product.ts'
import { productDepth } from '../bridge/product-depth.ts'
import { compileStudio, readComposition } from '../bridge/studio/compile.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const manual='按品牌维护文章和视频脚本，审核后进入日历。排期只需在本地显示。'
const input=(plan=manual):AgentBrief=>({original:manual,instruction:manual,kind:'build',current:null,plan})
const sample:Selection={topicsDesk:true,studio:{
  title:'山河编辑部',entity:'品牌',subtitle:'按渠道管理图书宣传',focus:'图书发行推广',
  formats:[{id:'article',label:'长文',hint:'正文',instruction:'写清论据'},
    {id:'script',label:'视频脚本',hint:'场景',instruction:'带时间轴'}],
  ai:false,insights:false,calendar:true,topics:['读者困惑'],channels:['月刊'],accent:'#123456',
}}
const candidate=(patch:Partial<Selection['studio']>):Selection=>({...sample,studio:{...sample.studio,...patch}})
const seed=reviewCases[3]!.candidate
const ask=(outputs:unknown[])=>{
 const calls:BuildPhase[]=[]
 return {calls,run:(brief:AgentBrief)=>createProduct(brief,async(prompt,schema,_,phase)=>{
   assert.ok(prompt&&schema);calls.push(phase)
   const next=outputs.shift()
   if(next===undefined)throw Error('Unexpected call')
   return JSON.stringify(next)
 },new AbortController().signal)}
}

test('scope can be locally restricted without throwing away related responsibilities',()=>{
  assert.ok(couldCompose(input()))
  assert.equal(productDepth(input()),'platform')
  for(const plan of ['只保留品牌文案字数统计，不要平台','把品牌稿件与编辑流程做成静态展示页',
      manual+'\n请优先采纳我的反馈：仅保留日历',manual+'\n请优先采纳我的反馈：只保留文章字数统计']) {
    assert.ok(!couldCompose(input(plan)),plan)
  }
})
test('accepted formats, explicit omissions, dated work and runtime permission are separate',()=>{
  const plan=input('保存品牌选题库。做文章、图文、视频脚本和推广计划，审核后排期。\n应用内 AI 用途 · 根据材料起草\n'+
    '真实视频如何处理？：生成定时文字分镜预览\n请优先采纳我的反馈：不要图文，去掉日历')
  assert.deepEqual(coverageGaps(plan,sample).sort(),['missing:campaign','missing:ai','missing:video','excluded:calendar'].sort())
  assert.ok(coverageGaps(plan,candidate({formats:[...sample.studio.formats,
    {id:'graphic',label:'图文',hint:'文字',instruction:'分卡'}]})).includes('excluded:graphic'))
  assert.deepEqual(coverageGaps(input('由品牌运营手写文章和视频脚本。范围 · 无法导出真实视频文件。'),sample),[])
  assert.deepEqual(coverageGaps(input(manual+'\n处理方式 · 仅用本地逻辑，不调用应用内 AI。'),candidate({ai:true})),['excluded:ai'])
})
test('the corrected composition must restore the required calendar and preserve unrelated parts',async()=>{
  const f=ask([candidate({calendar:false}),sample])
  const result=await f.run(input())
  assert.ok('files' in result)
  assert.deepEqual(f.calls,['design','repair'])
  assert.deepEqual(readComposition(result.files),sample)
})
test('a second omission uses the general implementation path, never an incomplete editor',async()=>{
  const missing=candidate({calendar:false})
  const f=ask([missing,missing,seed,{issues:[]}])
  const result=await f.run(input())
  assert.ok('files' in result && !readComposition(result.files))
  assert.deepEqual(f.calls,['design','repair','compose','review'])
})
test('an incremental styling request cannot discard an existing activity',async()=>{
  const b:AgentBrief={...input(),current:compileStudio(sample.studio,true),plan:undefined,instruction:'只把配色改为暖色'}
  const recolor=candidate({accent:'#963408'})
  const f=ask([candidate({calendar:false,accent:'#963408'}),recolor])
  const result=await f.run(b)
  assert.ok('files' in result)
  assert.deepEqual(readComposition(result.files),recolor)
  assert.deepEqual(f.calls,['design','repair'])
  assert.deepEqual(coverageGaps(b,sample,sample),['no-change'])
})
test('an unchanged edit cannot pass the provider boundary as a new version',async()=>{
  const produce=async function*(){ yield JSON.stringify({type:'result',result:seed})+'\n' }
  const b:AgentBrief={...input(),current:seed.files,plan:undefined}
  await assert.rejects(readGeneration(produce(),b,async()=>{}),/完全相同/)
  const different={...b,current:{...seed.files,css:'.before { margin: 0 }'}}
  assert.deepEqual(await readGeneration(produce(),different,async()=>{}),seed)
})
test('an overlooked field of work can earn a review from the design it actually produces',async()=>{
  const original='器材租赁工作台，登记器材、外借、分批归还、损坏送修，随时查看可租件数。'
  const brief:AgentBrief={instruction:original,original,kind:'build',current:null}
  const steps=['登记','借出','归还','送修']
  const built={...seed,blueprint:{...seed.blueprint,architecture:{...seed.blueprint!.architecture,modules:steps},steps,checks:['数量守恒','冲销修理']}}
  const f=ask([built,{issues:[]}]);await f.run(brief)
  assert.deepEqual(f.calls,['compose','review'])
  const compact=ask([built]);await compact.run({...brief,instruction:'只做一页器材登记表'})
  assert.deepEqual(compact.calls,['compose'])
})
test('a second design pass cannot drop only one of the open questions or remove a choice',async()=>{
  const questions=[{question:'如何预览？',choices:['文字','卡片']},{question:'何时执行？',choices:['手动','以后再说']}]
  const blueprint={...seed.blueprint!,steps:['开始'],questions}
  const initial={title:seed.title,notes:'初稿',blueprint}
  for (const fewer of [[questions[0]],[{...questions[0],choices:['文字','图标']},questions[1]]]){
    const f=ask([{...initial,shape:'platform'},{...initial,notes:'复核',blueprint:{...blueprint,questions:fewer}}])
    const result=await f.run({...input(),plan:undefined,kind:'plan'})
    assert.deepEqual(f.calls,['discovery','design'])
    assert.deepEqual(result.blueprint?.questions,questions)
  }
})
test('non-AI choices and color notes retain the capability without blocking a real edit',()=>{
  for (const ai of [null,{purpose:'写稿',input:'材料',output:'初稿'}]){
    const item={question:'何时执行？',choices:['按日历手动完成','只记录']}
    const draft={...seed.blueprint!,architecture:{...seed.blueprint!.architecture!,ai},questions:[item]}
    const approved=planText(draft)+'\n'+item.question+'：按日历手动完成'
    assert.equal(approvedMode(draft,approved),!!ai)
    assert.equal(approvedMode(draft,approved+'\n请优先采纳我的反馈：改成暖色布局'),!!ai)
    assert.equal(approvedMode(draft,approved+'\n请优先采纳我的反馈：暖色布局，移除 AI'),undefined)
    assert.equal(approvedMode(draft,planText(draft)),undefined)
    assert.equal(approvedMode(draft,approved.replace('按日历手动完成','不用模型')),undefined)
    assert.equal(approvedMode(draft,approved.replace('模块分工','活动')),undefined)
  }
})
