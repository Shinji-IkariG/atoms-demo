import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { test } from 'node:test'
import { provider } from '../server/provider.ts'
import type { Workspace } from '../shared/contracts.ts'
import { previewKeys } from '../shared/trials.ts'
import { setup } from './support/db.ts'
import { fixture } from './support/fixture.ts'

const manual = { trials:true }
const preview = 'examples/cups/preview'

test('manual trials require opt-in and never apply to service providers', async t => {
  const service = { ...fixture, mode:'service' as const }
  for (const [generator, options] of [[provider('disabled'), undefined], [service, manual]] as const) {
    const { response, request } = await setup(t, generator, options)
    const health = await (await fetch(new URL('/api/health', response.url))).json()
    assert.equal(health.trials, undefined)
    const id = randomUUID()
    assert.equal((await request('POST','',{id,prompt:'普通工作区'})).status,201)
    assert.equal((await (await request('GET',id+'/workspace')).json()).manualTrials,undefined)
    assert.equal((await request('GET', preview)).status, 404)
    assert.equal((await request('POST', 'from-example', { id:randomUUID(), key:'cups' })).status, 404)
  }
  const { response, request } = await setup(t, fixture, manual)
  const health = await (await fetch(new URL('/api/health', response.url))).json()
  assert.equal(health.provider, 'local')
  assert.equal(health.trials, undefined)
  assert.equal((await request('GET', preview)).status, 200)
  const id = randomUUID()
  assert.equal((await request('POST','from-example',{id,key:'cups'})).status,201)
  assert.equal((await (await request('GET',id+'/workspace')).json()).manualTrials,undefined)
})

test('manual trials keep local Host, same origin, session and ownership checks', async t => {
  const { request, response } = await setup(t, provider('disabled'), manual)
  const input = { id:randomUUID(), key:'cups' }
  for (const path of ['/api/health','/api/projects/'+preview,'/api/projects/from-example']) {
    // Node fetch normalizes Host. Use the native client to exercise an actual foreign Host.
    const status = await new Promise<number | undefined>((resolve,reject) => {
      const headers = { Host:'localhost.example.invalid', cookie:response.headers.get('set-cookie')!.split(';')[0]! }
      const req = httpRequest(new URL(path, response.url), {
        method: path.endsWith('from-example') ? 'POST' : 'GET', headers,
      }, res => { res.resume(); resolve(res.statusCode) })
      req.on('error',reject)
      req.end()
    })
    assert.equal(status, 403)
  }
  const badOrigins:Record<string,string>[] = [{origin:'https://example.invalid'},{'sec-fetch-site':'cross-site'}]
  for (const headers of badOrigins) {
    assert.equal((await request('GET',preview,undefined,headers)).status,403)
    assert.equal((await request('POST','from-example',input,headers)).status,403)
  }
  assert.equal((await request('GET',preview,undefined,{cookie:''})).status,404)
  assert.equal((await request('POST','from-example',input,{cookie:''})).status,401)
  assert.deepEqual((await (await request('GET')).json()).projects,[])
  assert.equal((await request('POST','from-example',input)).status,201)
  const other = {cookie:'atoms_workspace=' + 'a'.repeat(64)}
  assert.equal((await request('GET',input.id+'/workspace',undefined,other)).status,404)
  assert.equal((await request('POST','from-example',input,other)).status,409)
})

test('manual trials can be kept and edited without enabling generation or application AI', async t => {
  const { request, response } = await setup(t, provider('disabled'), manual)
  const origin = new URL(response.url).origin
  assert.deepEqual(await (await fetch(origin+'/api/health')).json(), {
    status:'ok', provider:'disabled', availability:'disabled', generation:false, trials:true,
  })
  for (const key of previewKeys) {
    const { revision, values } = await (await request('GET','examples/'+key+'/preview')).json()
    const id = randomUUID()
    const copy = {id, key, trial:{revision, values}}
    assert.equal((await request('POST','from-example',copy)).status,201)
    assert.equal((await request('POST','from-example',copy)).status,200)
    const workspace = async ():Promise<Workspace> => (await request('GET',id+'/workspace')).json()
    const w = await workspace()
    assert.equal(w.contentEnabled,false)
    assert.equal(w.manualTrials,true)
    assert.deepEqual(w.data,{revision:1,values})
    assert.ok(w.active)
    const versionId = w.active.id
    for (const kind of ['plan','build']) {
      const job = await request('POST',id+'/jobs',{id:randomUUID(),kind,baseId:versionId,instruction:'修改标题'})
      assert.equal(job.status,503)
      assert.equal((await job.json()).code,'UNAVAILABLE')
    }
    const generate = await request('POST',id+'/versions/'+versionId+'/content',{
      id:randomUUID(), instruction:'写标题',input:'社区活动',confirmed:true,revision:w.project.revision,
    },{origin})
    assert.equal(generate.status,403)
    assert.equal((await generate.json()).code,'AI_DISABLED')
    assert.deepEqual(await workspace(),w)
    const next = {...values, test:'手动保存'}
    assert.equal((await request('PUT',id+'/data',{versionId,revision:w.data.revision,values:next})).status,200)
    assert.deepEqual((await workspace()).data,{revision:2,values:next})
  }
})
