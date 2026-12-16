import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import express from 'express'
import { projectApi } from '../server/api.ts'
import { openStore } from '../server/database.ts'
import { provider } from '../server/provider.ts'
import { createRunner } from '../server/runner.ts'
import type { Provider, Workspace } from '../shared/contracts.ts'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import { previewKeys } from '../shared/trials.ts'
import { isolated } from './support/db.ts'

const plan = { title:'摘要', notes:'编辑摘要' }
const build = {
  ...plan, files:{ html:'<main>摘要</main>', css:'', js:'window.appAI.generate({})' },
  blueprint:{
    goal:'摘要', steps:['输入'], storage:'本地', checks:['查看'], questions:[], limits:[],
    architecture:{ audience:'读者', modules:['摘要'], flow:'编辑', recovery:'手改',
      ai:{ purpose:'概括', input:'文章', output:'摘要' } },
  },
}

async function bridge(t: TestContext, identity?:Provider) {
  const dir = await mkdtemp(join(tmpdir(),'cap-'))
  const socket = join(dir,'s')
  const calls:string[] = []
  const server = createServer(async (req,res) => {
    const mode = req.headers['x-atoms-provider']
    calls.push(mode + ' ' + req.url)
    res.setHeader('x-atoms-protocol',BRIDGE_PROTOCOL)
    if (req.url === '/ready') return res.setHeader('x-atoms-availability','ready').end(identity ?? mode)
    let body = ''
    for await (const chunk of req) body += chunk
    const result = req.url === '/content' ? { text:'摘要' } : JSON.parse(body).kind === 'build' ? build : plan
    res.end('{"type":"started"}\n' + JSON.stringify({ type:'result', result }) + '\n')
  })
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await once(server,'close')
    await rm(dir,{ recursive:true, force:true })
  })
  server.listen(socket)
  await once(server,'listening')
  return { socket, calls }
}

test('service rejects local readiness and disabled never contacts the bridge', async t => {
  const { socket, calls } = await bridge(t,'local')
  const service = provider('service',socket)
  assert.equal(await service.availability!(),'incompatible')
  assert.equal(await service.ready(),false)
  const disabled = provider('disabled',socket)
  assert.equal(await disabled.ready(),false)
  await assert.rejects(disabled.generate({
    kind:'plan', instruction:'摘要', original:'摘要', current:null,
  },new AbortController().signal,async () => {}),{ code:'UNAVAILABLE' })
  assert.deepEqual(calls,['service /ready','service /ready'])
})

async function instance(schema:string, mode:Provider, socket:string, cookie:string) {
  const store = await openStore(schema)
  const generator = provider(mode,socket)
  const runner = createRunner(store,generator)
  const app = express()
  app.use('/api',projectApi(store,runner,{ trials:mode === 'service' }))
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  async function request(path:string, status:number, data?:unknown) {
    const response = await fetch(origin+'/api/'+path,{
      method:data === undefined ? 'GET' : 'POST',
      headers:{ cookie, origin, 'content-type':'application/json' }, body:JSON.stringify(data),
    })
    assert.equal(response.status,status,mode+' '+path)
    return response.json()
  }
  return {
    generator, request,
    async close() {
      server.close()
      server.closeAllConnections()
      await once(server,'close')
      await runner.close()
      await store.close()
    },
  }
}

test('reopening local apps under service and disabled identities recomputes permissions', async t => {
  const { socket, calls } = await bridge(t)
  const db = await isolated()
  await db.store.close()
  t.after(() => db.drop(true))
  const cookie = 'atoms_workspace=' + randomUUID().replaceAll('-','').repeat(2)
  const examples = ['editorial','repair','drafts','explain','cups','index'].map(key => ({ key,id:randomUUID() }))
  const id = randomUUID(), version = randomUUID()
  const path = 'projects/'+id
  const saved = new Map<string,Workspace['active']>()
  for (const mode of ['local','service','disabled'] as const) {
    const { generator, request, close } = await instance(db.schema,mode,socket,cookie)
    try {
      const local = mode === 'local'
      const disabled = mode === 'disabled'
      assert.equal(typeof generator.generateContent,local ? 'function' : 'undefined')
      assert.deepEqual(await request('health',200),{
        status:'ok', provider:mode, generation:!disabled, availability:disabled ? 'disabled' : 'ready',
      })
      for (const key of previewKeys) await request('projects/examples/'+key+'/preview',local ? 200 : 404)
      for (const example of examples) {
        await request('projects/from-example',local ? 201 : 404,local ? example : { ...example,id:randomUUID() })
      }
      if (local) await request('projects',201,{ id,prompt:'摘要' })
      const job = { id:local ? version : randomUUID(), kind:local ? 'build' : 'plan',
        instruction:'摘要', baseId:local ? null : version }
      const accepted = await request(path+'/jobs',disabled ? 503 : 202,job)
      if (disabled) assert.equal(accepted.code,'UNAVAILABLE')
      else {
        let current = accepted
        for (let i=0; i<200 && current.status === 'running'; i++) {
          await setTimeout(10)
          current = await request(path+'/jobs/'+job.id,200)
        }
        assert.equal(current.status,'complete',current.notes)
      }
      for (const project of [{ id },...examples]) {
        const base = 'projects/'+project.id
        const workspace:Workspace = await request(base+'/workspace',200)
        assert.equal(workspace.manualTrials,undefined)
        assert.equal(workspace.contentEnabled,local)
        const active = workspace.active
        assert.ok(active)
        if (local) saved.set(project.id,active)
        else assert.deepEqual(active,saved.get(project.id))
        if (project.id === id) {
          assert.equal(active.id,version)
          assert.ok(active.contentAI)
        }
        if (local && project.id !== id) continue
        const input = { id:randomUUID(), revision:workspace.project.revision, confirmed:true,
          instruction:'概括', input:'示例' }
        const result = await request(base+'/versions/'+active.id+'/content',local ? 200 : 403,input)
        if (local) assert.deepEqual(result,{ id:input.id,text:'摘要' })
        else assert.equal(result.code,'AI_DISABLED')
      }
      assert.deepEqual(calls.splice(0),disabled ? [] : [
        mode+' /ready', mode+' /generate', ...(local ? ['local /content'] : []),
      ])
    } finally { await close() }
  }
})
