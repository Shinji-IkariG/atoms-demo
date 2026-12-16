import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief } from '../shared/contracts.ts'
import { coverageGaps } from '../bridge/studio/coverage.ts'
import { chooseStudio, type Selection } from '../bridge/studio/selection.ts'

const original='编辑文章和脚本，发布渠道仅限旧站。'
function brief(plan:string):AgentBrief {
  return {kind:'build',original,instruction:original,current:null,plan}
}
function choice(...channels:string[]):Selection {
  return {topicsDesk:false,studio:{
    title:'创作', subtitle:'内容', entity:'品牌', focus:'创作', topics:['故事'], channels,
    formats:[{id:'graphic',label:'图文',hint:'图片',instruction:'写图文'},
      {id:'social',label:'社媒短帖',hint:'要点',instruction:'写短帖'}],
    ai:false, calendar:false, insights:false, accent:'#125548',
  }}
}

test('最终渠道覆盖原始要求，跨体裁纠正一次，仍有多余渠道则回退',async()=>{
  const input=brief('编辑图文和社媒短帖，渠道仅限旧站。最终发布渠道仅限「新站」、简报，不要旧站。')
  for(const second of [choice('简报','新站'),choice('简报','新站','旧站')]){
    const stages:string[]=[]
    const result=await chooseStudio(input,async(prompt,_schema,_effort,stage)=>{
      stages.push(stage)
      if(stage==='repair') assert.match(prompt,/channels: /)
      return JSON.stringify(stage==='design'?choice('旧站'):second)
    })
    assert.deepEqual(stages,['design','repair'])
    assert.deepEqual(result,second.studio.channels.length===2?second:null)
  }
})

test('English channel lists require exact membership independent of case and order',()=>{
  const input=brief('Publishing channels are limited to Blog, Team News and RSS, not Print.')
  assert.deepEqual(coverageGaps(input,choice('ＲＳＳ','Team News','blog')),[])
  for(const candidate of [choice('Blog'),choice('Team News','Blog','Print'),choice('RSS','Blog','Team News','Print')]){
    assert.match(coverageGaps(input,candidate)[0]!,/^channels:/)
  }
})

test('排除渠道不限定其余选择',()=>{
  for(const text of ['移除发布渠道旧站','Exclude channel: 旧站']){
    assert.deepEqual(coverageGaps(brief(text),choice('新站','简报')),[])
    assert.ok(coverageGaps(brief(text),choice('旧站')).length)
  }
})

test('渠道示例、未选问题、频率和已撤销限制均不指定渠道',()=>{
  for(const text of ['发布渠道例如旧站','发布渠道仅限旧站？：不限制','每月发布','渠道仅限旧站。渠道不限',
    '渠道不仅限于旧站','不要限制渠道','Channels include Blog and Print','Channels are not limited to Print']){
    assert.deepEqual(coverageGaps(brief(text),choice('新站')),[],text)
  }
})

test('原样返回旧配置时仍可纠正明确的渠道变更',async()=>{
  const previous=choice('旧站')
  const updated=choice('新站')
  const input=brief('渠道仅限新站而非旧站，全部手写。')
  const result=await chooseStudio(input,async(_prompt,_schema,_effort,stage)=>
    JSON.stringify(stage==='design'?previous:updated),previous)
  assert.deepEqual(result,updated)
})
