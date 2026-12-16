import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { Workspace } from '../shared/contracts.ts'
import { previewKeys } from '../shared/trials.ts'
import type { TrialPreview } from '../shared/trials.ts'
import { verifiedExamples } from '../server/verified-examples.ts'
import { setup } from './support/db.ts'
import { fixture } from './support/fixture.ts'

for (const key of previewKeys) {
  test(key + ' preview is anonymous sample data and can be kept without a model call', async t => {
    let calls = 0
    async function unexpected(): Promise<never> { calls++; throw Error('unexpected generation') }
    const { request } = await setup(t, { ...fixture, generate: unexpected, generateContent: unexpected })
    const url = 'examples/' + key + '/preview'
    const preview = await request('GET',url)
    assert.equal(preview.status,200)
    assert.equal(preview.headers.get('cache-control'),'no-store')
    const {files, title, values, revision}:TrialPreview = await preview.json()
    assert.deepEqual(files,verifiedExamples[key].result.files)
    assert.equal(title,verifiedExamples[key].result.title)
    if (key==='editorial') {
      const pick = await request('GET', url+'?day=2028-01-03')
      const demo = (await pick.json()).values.editorialWorkspace1
      assert.equal(demo.tasks[0].at, '2028-01-03T18:30')
      for (const [day,hits] of [['2027-12-27',1],['2028-01-03',3]]) {
        const rows=demo.signals.filter((x:{date:string})=>x.date===day)
        assert.equal(rows.length,4)
        assert.equal(rows.filter((x:{mentioned:boolean})=>x.mentioned).length,hits)
      }
      assert.equal((await request('GET',url+'?day=2028-02-30')).status,400)
    }
    assert.deepEqual((await (await request('GET')).json()).projects,[])
    const id = randomUUID()
    if (key === 'cups') (values.cups as unknown[]).push({id:'only-this-session',ml:300,status:'合格'})
    const copy = () => request('POST','from-example',{ id,key,trial:{revision,values} })
    const results = await Promise.all([copy(),copy()])
    assert.deepEqual(results.map(r=>r.status).sort(),[200,201])
    const w:Workspace = await (await request('GET',id+'/workspace')).json()
    assert.equal(w.versions.length,1)
    assert.deepEqual(w.active?.files,files)
    assert.match(w.active!.notes,/体验/)
    assert.deepEqual(w.data,{revision:1,values})
    if (key === 'cups') {
      const next:TrialPreview = await (await request('GET',url)).json()
      assert.notDeepEqual(next.values,values)
      const result = await request('POST','from-example',{ id,key,trial:{revision,values:next.values} })
      assert.equal(result.status,409)
      assert.deepEqual((await (await request('GET',id+'/workspace')).json()).data,w.data)
    }
    assert.equal(calls,0)
  })
}

test('trial is private, bounded and bound to the exact server-owned application', async t=>{
  const {request} = await setup(t,fixture)
  const url = 'examples/cups/preview'
  const off = await setup(t)
  assert.equal((await off.request('GET', url)).status,404)
  assert.equal((await request('GET',url,undefined,{cookie:''})).status,404)
  assert.equal((await request('GET',url,undefined,{origin:'https://example.invalid'})).status,403)
  for (const key of ['constructor','drafts','unknown']) {
    assert.equal((await request('GET','examples/'+key+'/preview')).status,404)
  }
  const {revision,values}: TrialPreview = await (await request('GET',url)).json()
  const input = {id:randomUUID(), key:'cups',trial:{revision,values}}
  const send = (overrides:object) => request('POST','from-example',{...input,...overrides})
  assert.equal((await send({key:'drafts'})).status,409)
  assert.equal((await send({key:'repair'})).status,409)
  assert.equal((await send({trial:{revision:'0'.repeat(64),values}})).status,409)
  assert.equal((await send({trial:{revision,values:{unrelated:[]}}})).status,409)
  assert.equal((await send({trial:{revision,values:{cups:['x'.repeat(100001)]}}})).status,400)
  assert.equal((await send({trial:{revision,values,files:{}}})).status,400)
  assert.equal((await send({trial:{revision,values:{cups:['\0']}}})).status,400)
  assert.deepEqual((await (await request('GET')).json()).projects,[])
})
