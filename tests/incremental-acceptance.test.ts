import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { schemaFor } from '../bridge/prompt.ts'
import { agentBuild, type AgentBrief } from '../shared/contracts.ts'
import type { Scenario } from '../shared/checks.ts'

const previous:Scenario = {
  name:'入库', reopen:{ input:'#name', target:'#saved' },
  steps:[
    { action:'fill', selector:'#name', value:'松果' },
    { action:'click', selector:'#save', value:'' },
    { action:'contains', selector:'#saved', value:'松果' },
  ],
}
const journey:Scenario = {
  ...previous, name:'借出后核对外借清单',
  steps:[...previous.steps,
    { action:'click', selector:'#lend', value:'' },
    { action:'click', selector:'#loans', value:'' },
    { action:'contains', selector:'#out', value:'松果' },
  ],
}

async function edit(previousScenario:Scenario | null, scenario:unknown) {
  const brief:AgentBrief = {
    kind:'build', instruction:'借出后可以在外借清单找到', original:'器材管理',
    current:{
      html:'<input id="name"><button id="save">入库</button><p id="saved"></p><div id="desk"></div>',
      css:'body{margin:0}'+' '.repeat(28000),
      js:`const el=id=>document.getElementById(id)
          el('saved').textContent=appStore.get('asset','')
          el('save').onclick=()=>{const name=el('name').value;if(appStore.set('asset',name))el('saved').textContent=name}
          // end setup`,
    },
    previousScenario,
  }
  const phases:string[] = []
  const result = await createProduct(brief, async (prompt,schema,_effort,phase) => {
    phases.push(phase)
    if (phase==='review') return '{"issues":[]}'
    assert.match(prompt,/scenario.*changed behavior/)
    const fields = schema as { properties:Record<string,unknown>,required:string[] }
    assert.deepEqual(fields.required.toSorted(), ['blueprint','notes','patch','scenario','title'])
    assert.deepEqual(Object.keys(fields.properties).sort(),fields.required.toSorted())
    assert.deepEqual(fields.properties.scenario,Reflect.get(schemaFor('build').properties,'scenario'))
    return JSON.stringify({
      title:'器材管理', notes:'增加外借清单。', scenario,
      blueprint:{ goal:'借出器材', steps:['入库','借出'], storage:'器材', checks:['可查借出记录'],
        questions:[], limits:[], architecture:{ audience:'店员', modules:['入库','外借'], flow:'借出入库器材', recovery:'重试', ai:null } },
      patch:{ edits:[
        {file:'html',find:'<div id="desk"></div>',replace:'<button id="lend">借出</button><button id="loans">外借清单</button><output id="out" hidden></output>'},
        {file:'js',find:'// end setup',replace:`el('lend').onclick=()=>appStore.set('loan',el('saved').textContent)
          el('loans').onclick=()=>{el('out').hidden=false;el('out').textContent=appStore.get('loan','')}`},
      ] },
    })
  },new AbortController().signal)
  assert.deepEqual(phases,['compose','review'])
  return agentBuild.parse(result)
}

test('large incremental edits can replace or introduce an offline acceptance journey without an extra turn', async()=>{
  for (const before of [previous,null]) {
    const built = await edit(before,journey)
    assert.deepEqual(built.scenario,journey)
    assert.equal(built.notes,'增加外借清单。')
    assert.match(built.files.html,/外借清单/)
  }
  assert.equal(previous.steps.length,3)
})

test('two successive edits without a usable new journey retain the prior steps and reopen proof',async()=>{
  let prior = journey
  const copy = structuredClone(journey)
  copy.name='改名不能证明新增步骤'
  copy.steps[1]!.value='ignored'
  copy.reopen={input:'',target:''}
  for (const next of [null, undefined, {...journey, steps:journey.steps.slice(0,1)}, copy]) {
    const built = await edit(prior,next)
    assert.deepEqual(built.scenario,journey)
    assert.match(built.notes,/沿用上版操作，本次改动请手动核对/)
    prior = built.scenario!
  }
  assert.doesNotMatch((await edit(null,null)).notes,/沿用上版/)
})

test('an updated assertion or a repaired reopen target is retained',async()=>{
  const changed = structuredClone(journey)
  changed.steps.at(-1)!.value='借出 1 件'
  assert.deepEqual((await edit(journey,changed)).scenario,changed)
  const corrected = {...journey,reopen:{input:'#name',target:'#restored'}}
  assert.deepEqual((await edit(journey,corrected)).scenario,corrected)
})
