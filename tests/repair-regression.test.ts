import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { verifiedRepair } from '../bridge/verified-repair.ts'
import type { Scenario } from '../shared/checks.ts'
import type { AgentBrief, BuildPhase, SourceFiles } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const seed = reviewCases[3]!.candidate
const architecture = seed.blueprint!.architecture!
const original = '交班工作台，录入和查阅两个模块联动，查阅后可返回接着录入'
const previous: Scenario = { name:'查阅后返回录入', steps:[
  {action:'click', selector:'#read', value:''},
  {action:'click', selector:'#write', value:''},
  {action:'visible', selector:'#entry', value:''},
] }
const edit = (file:keyof SourceFiles, find:string, replace:string) => ({ edits:[{file,find,replace}] })

async function repair(brief:AgentBrief, files:SourceFiles, gap:string, patch:ReturnType<typeof edit>) {
  const issues = [{priority:'must',risk:brief.previousScenario?'handoff':'persistence',checkpoint:0,gap,change:'修复问题并保留已有操作'}]
  const replies = [{...seed,files}, {issues}, patch, {issues:[]}]
  const phases:BuildPhase[] = []
  let instructions = ''
  const result = await createProduct(brief, async (prompt,_schema,_effort,phase) => {
    phases.push(phase)
    if (phase === 'repair') instructions=prompt
    return JSON.stringify(replies.shift())
  },new AbortController().signal)
  assert.ok('files' in result)
  return { result, phases, instructions }
}

test('repair a mismatched read key without discarding either the old read or existing write', async () => {
  const brief:AgentBrief = {kind:'build',original,instruction:original,current:null}
  const load = "window.appStore.get('handover', [])"
  const stale = "window.appStore.get('handvoer', [])"
  const files = {...seed.files,js:seed.files.js.replace(load,stale)}
  const gap = '录入后查阅为空，读取键与写入键不一致'
  for (const patch of [
    edit('js',stale,load),
    edit('js',"set('handover'","set('handvoer'"),
  ]) {
    const blocked = await repair(brief,files,gap,patch)
    assert.deepEqual(blocked.phases,['compose','review','repair'])
    assert.deepEqual(blocked.result.files,files)
  }
  const fallback = "window.appStore.get('handover', " + stale + ")"
  const accepted = await repair(brief,files,gap,edit('js',stale,fallback))
  assert.match(accepted.instructions,/write key first.*old read as a fallback/)
  assert.deepEqual(accepted.phases,['compose','review','repair','review'])
  assert.equal(accepted.result.files.js, seed.files.js.replace(load,fallback))
})

test('a new append-and-read trial cannot authorize breaking the previous route back to entry', async () => {
  const current = {...seed.files,js:seed.files.js.replace("el('write').onclick = () => showHistory(false)",
    "document.addEventListener('click', ev => { if(ev.target.id === 'write') showHistory(false) })")}
  const instruction = '扩展为两个模块联动的交班工作台，保留返回录入，增加查阅页条数、明确继续录入入口。'
  const brief:AgentBrief = {kind:'build',original,instruction,current,previousScenario:previous}
  const files = {...current,js:current.js.replace("el('entry').hidden = active",
    "el('entry').hidden = active; el('read').textContent = '查阅 ' + load().length")}
  const gap = '查阅后要有明确的「继续录入」入口'
  const find = 'id="write">录入'
  const blocked = await repair(brief,files,gap,edit('html',find,'id="resume">继续录入'))
  assert.deepEqual(blocked.phases,['compose','review','repair'])
  assert.deepEqual(blocked.result.files,files)
  const label = 'id="write">继续录入'
  const accepted = await repair(brief,files,gap,edit('html',find,label))
  assert.match(accepted.instructions,/current scenario and previousScenario, including reopen/)
  assert.deepEqual(accepted.phases,['compose','review','repair','review'])
  assert.deepEqual(accepted.result.files,{...files,html:files.html.replace(find,label)})
})

test('both trials retain distinct controls and reopen targets, even without a new scenario', () => {
  const files = {...seed.files,html:seed.files.html+
    '<input id="oldInput"><p id="oldView"></p><input id="newInput"><p id="newView"></p>'}
  const before = {...previous,reopen:{input:'#oldInput',target:'#oldView'}}
  const now = {...seed.scenario!,reopen:{input:'#newInput',target:'#newView'}}
  const patch = (id:string) => JSON.stringify(edit('html','id="'+id+'"','id="other"'))
  for (const id of ['write','oldInput','oldView']) {
    for (const trial of [null,now]) {
      assert.throws(()=>verifiedRepair(files,patch(id),architecture,trial,before), /Invalid source repair/)
    }
  }
  for (const id of ['save','newInput','newView']) {
    assert.throws(()=>verifiedRepair(files,patch(id),architecture,now,before), /Invalid source repair/)
  }
  const duplicate = JSON.stringify(edit('html','id="write"','id="write"></button><button id="write"'))
  assert.throws(()=>verifiedRepair(files,duplicate,architecture,now,before), /Invalid source repair/)
  const absent = {...previous,reopen:{input:'#removed',target:'#dynamic'}}
  assert.ok(verifiedRepair(files,patch('oldInput'),architecture,now,absent))
})
