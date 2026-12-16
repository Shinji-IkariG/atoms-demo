import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { EventEmitter } from 'node:events'
import type { Response } from 'express'
import { contentService } from '../server/content.ts'
import { ApiError } from '../server/problem.ts'
import type { Generator } from '../server/provider.ts'
import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import { setup } from './support/db.ts'
import { fixture } from './support/fixture.ts'

const files = { html:'<main>编辑器</main>', css:'', js:'' }
const brief = { instruction:' 改写 ', input:' 私人原文\n' }
const requestBody = (revision = 2) => ({ ...brief, id:randomUUID(), revision, confirmed:true })
const output = ' <strong>文本</strong>\n'

async function prepare(t: TestContext, generateContent: Generator['generateContent'], mode: Generator['mode'] = 'local') {
  const { store, request, response } = await setup(t, { ...fixture, mode, generateContent })
  const origin = new URL(response.url).origin
  const cookie = response.headers.get('set-cookie')!.split(';')[0]!
  const owner = createHash('sha256').update(cookie.split('=')[1]!).digest('hex')
  const id = randomUUID(), version = randomUUID()
  await store.create(owner, { id, prompt:'编辑器' })
  await store.submit(owner,id,{ id:version, kind:'build', baseId:null, instruction:'创建' })
  await store.finish(owner,id,version,{ status:'complete', result:{
    title:'编辑器', notes:'完成', files, blueprint:{
      goal:'编辑', steps:['写'], storage:'暂存', checks:['读'], limits:[], questions:[],
      architecture:{ audience:'作者', modules:['编辑器'], flow:'写作', recovery:'保留',
        ai:{ purpose:'改写', input:'原文', output:'新稿' } },
    },
  } })
  const path = id + '/versions/' + version
  const post = (data:unknown = requestBody(), headers = { origin }) => request('POST',path+'/content',data,headers)
  const workspace = async () => (await request('GET',id+'/workspace')).json()
  const stopRequest = (signal:AbortSignal) => fetch(response.url+'/'+path+'/content', {
    method:'POST', signal, headers:{ origin, cookie, 'content-type':'application/json' }, body:JSON.stringify(requestBody()),
  })
  return { store, request, origin, owner, id, version, path, post, workspace, stopRequest }
}

test('content requires a session, same origin, ownership and explicit approval', async t => {
  let calls = 0
  const { post, origin, request, path } = await prepare(t,async () => { calls++; return output })
  const data = requestBody()
  assert.equal((await request('POST',path+'/content',data)).status,403)
  assert.equal((await post(data,{ origin:'https://example.org' })).status,403)
  assert.equal((await request('POST',path+'/content',data,{ origin,cookie:'' })).status,401)
  assert.equal((await request('POST',path+'/content',data,{ origin,cookie:'atoms_workspace='+'a'.repeat(64) })).status,404)
  for (const extra of [{ confirmed:false }, { confirmed:undefined }, { input:' ' }, { secret:true }]) {
    assert.equal((await post({ ...data,...extra })).status,400)
  }
  assert.equal((await post(requestBody(1))).status,409)
  assert.equal(calls,0)
})

test('only local providers implementing content can enable it', async t => {
  for (const mode of ['local','disabled'] as const) {
    const { workspace,post } = await prepare(t,mode === 'local' ? undefined : async () => output,mode)
    assert.equal((await workspace()).contentEnabled,false)
    assert.equal((await post()).status,403)
  }
})

test('one reservation, exact approved input and plain text, no workspace mutations', async t => {
  const began = Promise.withResolvers<void>(), result = Promise.withResolvers<string>()
  const calls:unknown[] = []
  const { post,workspace } = await prepare(t,async input => {
    calls.push(input)
    began.resolve()
    return result.promise
  })
  const before = await workspace()
  assert.equal(before.contentEnabled,true)
  const data = requestBody()
  const first = post(data)
  await began.promise
  assert.equal((await post()).status,429)
  result.resolve(output)
  assert.deepEqual(await (await first).json(),{ id:data.id,text:output })
  assert.equal((await post(data)).status,409)
  assert.deepEqual(calls,[brief])
  assert.deepEqual(await workspace(),before)
})

test('editing invalidates generation and restoring rejects a racing result', async t => {
  const started = Promise.withResolvers<AbortSignal>(), late = Promise.withResolvers<string>()
  const second = Promise.withResolvers<void>(), racing = Promise.withResolvers<string>()
  let calls = 0
  const { post,request,id,version,path,origin } = await prepare(t,async (_,signal) => {
    if (++calls === 1) { started.resolve(signal); return late.promise }
    second.resolve()
    return racing.promise
  })
  const first = post()
  const signal = await started.promise
  const edit = randomUUID()
  const changed = await (await request('POST',id+'/edits',{ id:edit,baseId:version,files:{ ...files,css:'main{color:red}' } })).json()
  assert.equal(changed.contentEnabled,true)
  assert.equal((await first).status,409)
  assert.equal(signal.aborted,true)
  late.resolve(output)
  assert.equal((await post(requestBody(changed.project.revision))).status,409)
  const next = request('POST',id+'/versions/'+edit+'/content',requestBody(changed.project.revision),
    { origin })
  await second.promise
  const restored = await (await request('POST',path+'/restore',{ baseId:edit })).json()
  assert.equal(restored.contentEnabled,true)
  racing.resolve(output)
  assert.equal((await next).status,409)
  assert.equal(calls,2)
})

for (const reason of ['disconnect','timeout','database']) {
  test(reason+' aborts an uncooperative provider and releases exactly once', { timeout:10000 }, async t => {
    const began = Promise.withResolvers<AbortSignal>(), late = Promise.withResolvers<string>()
    const finished = Promise.withResolvers<void>()
    let calls = 0
    const { store,post,stopRequest } = await prepare(t,async (_,signal) => {
      if (++calls > 1) return output
      began.resolve(signal)
      return late.promise
    })
    const finish = store.finishContent
    const statuses:string[] = []
    store.finishContent = async (...args) => {
      statuses.push(args[4])
      const valid = await finish(...args)
      finished.resolve()
      return valid
    }
    if (reason === 'database') store.contentCurrent = async () => { throw Error(brief.input) }
    if (reason === 'timeout') t.mock.timers.enable({ apis:['setTimeout'] })
    const client = new AbortController()
    const first = stopRequest(client.signal)
    const signal = await began.promise
    if (reason === 'disconnect') {
      client.abort()
      await assert.rejects(first,{ name:'AbortError' })
    } else {
      if (reason === 'timeout') {
        t.mock.timers.tick(CONTENT_TIMEOUT)
        t.mock.timers.reset()
      }
      const response = await first
      assert.equal(response.status,reason === 'timeout' ? 504 : 503)
      assert.ok(!(await response.text()).includes(brief.input.trim()))
    }
    await finished.promise
    assert.equal(signal.aborted,true)
    late.resolve(output)
    assert.equal((await post()).status,200)
    assert.deepEqual(statuses,[reason === 'timeout' ? 'timeout' : 'cancelled','complete'])
  })
}

test('provider errors and invalid output never expose private text', async t => {
  const { post } = await prepare(t,async input => {
    if (input.input === brief.input) throw new ApiError(429,'RATE_LIMIT',brief.input+' secret')
    return '\u0000secret'
  })
  for (const [input,status] of [[brief.input,429],['other',503]] as const) {
    const response = await post({ ...requestBody(),input })
    assert.equal(response.status,status)
    assert.doesNotMatch(await response.text(),/secret|私人原文/)
  }
})

test('shutdown drains a delayed reservation without dispatching it', async t => {
  const { store,owner,id,version } = await prepare(t,undefined)
  const gate = Promise.withResolvers<void>()
  const start = store.startContent
  store.startContent = async (...args) => {
    await gate.promise
    await start(...args)
  }
  let calls = 0
  const service = contentService(store,{ ...fixture,async generateContent() { calls++; return output } })
  const res = Object.assign(new EventEmitter(),{ locals:{ owner } }) as unknown as Response
  const input = { ...requestBody(),confirmed:true as const }
  const running = service.run(res,id,version,input)
  const closing = service.close()
  await assert.rejects(running,{ status:503 })
  gate.resolve()
  await closing
  assert.equal(calls,0)
  await assert.rejects(start(owner,id,version,input),{ status:409 })
  assert.equal(await store.contentCurrent(owner,id,version,input.id),false)
})
