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
  const b={goal:description, steps:['登记商品与库存','创建订单','订单确认后扣减库存'],
    checks:['订单确认后库存正确','库存不足拒绝下单'],storage:'本地保存商品与订单',limits:[],questions:[],
    architecture:{audience:'店员',modules:['商品目录','库存明细','订单管理'],
      flow:'按商品建立订单，确认后联动更新库存',ai:null,recovery:'数量超出库存时提示并保留订单草稿'}}
  const f=fixture([{title:'小店工作台',notes:'核对库存联动',shape:'platform',blueprint:b}])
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
const issue={priority:'must',risk:'handoff',checkpoint:1,gap:'查看记录不完整',change:'补上记录入口'}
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

const trialChecks = ['借出后核对可借数','重开后借用记录仍在']
const trial={...seed, blueprint:{...seed.blueprint, checks:trialChecks}, notes:'已提供部分归还。'}
const privateIssue={ ...issue, gap:'secret code review',change:'secret file text' }
const stock={...privateIssue, risk:'calculation',checkpoint:1}
const reopen={...privateIssue,risk:'persistence',checkpoint:2}
const cssPatch={edits:[{file:'css',find:'38rem',replace:'43rem'}]}

test('a discarded revision points to the original blocker and its public acceptance step',async()=>{
  const f=fixture([trial,{issues:[{...reopen,priority:'should'},stock]},cssPatch,{issues:[reopen]}])
  const result=await f.generate(complex)
  assert.ok('files' in result)
  assert.deepEqual(result.files,trial.files)
  assert.match(result.notes,/自动修改未采用.*人工验收第 1 项.*换一组数字.*借出后核对可借数/)
  assert.doesNotMatch(result.notes,/secret|记录仍在/)
})
test('an improved revision only flags the remaining issue in the delivered source',async()=>{
  const f=fixture([trial,{issues:[stock,reopen]},{edits:[...cssPatch.edits,{file:'js',find:"'已追加'",replace:"'已追加，合计 ' + load().length"}]},{issues:[reopen]}])
  const result=await f.generate(complex)
  assert.ok('files' in result)
  assert.match(result.files.css,/43rem/)
  assert.match(result.notes,/本版已修订.*人工验收第 2 项.*保存后刷新.*重开后借用记录仍在/)
  assert.doesNotMatch(result.notes,/secret|借出后核对可借数/)
})
test('a missing or out-of-range mapping never attributes a defect to the wrong check',async()=>{
  for (const checkpoint of [0,6]) {
    const f=fixture([trial,{issues:[{...stock,checkpoint}]},{edits:[]}])
    const result=await f.generate(complex)
    assert.match(result.notes,/待解决.*换一组数字/)
    assert.doesNotMatch(result.notes,/人工验收第|secret|记录仍在|可借数/)
  }
})
test('the acceptance check is not interpolated partially and long notices are valid UTF-16',async()=>{
  const long={...trial,blueprint:{...trial.blueprint, checks:['限定条件'.repeat(39)+'不能保存']}}
  for (const prefix of ['', '甲']) {
    const f=fixture([{...long,notes:prefix+'😀'.repeat(89)},{issues:[stock]},cssPatch,{issues:[stock]}])
    const result=await f.generate(complex)
    assert.match(result.notes,/人工验收第 1 项.*换一组数字/)
    assert.doesNotMatch(result.notes,/限定条件|secret/)
    assert.ok(result.notes.isWellFormed() && result.notes.length<=180)
  }
})
test('a non-blocking finding retains the original notes and does not spend a repair turn',async()=>{
  const f=fixture([trial,{issues:[{...reopen,priority:'should'}]}])
  const result=await f.generate(complex)
  assert.equal(result.notes,trial.notes)
  assert.deepEqual(f.called,['compose','review'])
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
