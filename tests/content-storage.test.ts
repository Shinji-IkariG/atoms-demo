import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { connect, openStore, type Store } from '../server/database.ts'
import { CONTENT_LIMIT, CONTENT_TIMEOUT, CONTENT_WINDOW } from '../shared/limits.ts'
import { isolated } from './support/db.ts'

const files = { html: '<main>正文</main>', js: '', css: '' }
const legacy = { goal:'改文案', steps:['写正文'], storage:'暂存', checks:['能编辑'], limits:[], questions:[] }
const architecture = { audience:'编辑', modules:['编辑器'], flow:'编辑后保存', recovery:'保持旧稿',
  ai: { purpose:'调整语气', input:'原稿', output:'新文案' } }
const blueprint = { ...legacy, architecture }
const result = { title:'编辑器', files, notes:'完成', blueprint }
const request = (revision = 2) => ({ id:randomUUID(), revision, confirmed:true as const, instruction:'秘密指令', input:'秘密原稿' })
const build = (baseId: string | null) => ({ id:randomUUID(), kind:'build' as const, instruction:'生成', baseId })

async function create(store: Store, owner = randomUUID()) {
  const id = randomUUID(), job = build(null)
  await store.create(owner, { id, prompt:'改文案' })
  await store.submit(owner, id, job)
  await store.finish(owner, id, job.id, { status:'complete', result })
  return [owner, id, job.id] as const
}

async function fixture(t: TestContext) {
  const db = await isolated()
  const pool = connect(db.schema)
  t.after(async () => { await pool.end(); await db.drop() })
  return { ...db, pool, key:await create(db.store) }
}

test('v5 blueprint stays strict while v6 restores context and version-specific permissions', async t => {
  const { store, key, pool, schema } = await fixture(t)
  const [owner,id,v] = key
  assert.deepEqual((await pool.query('SELECT blueprint, architecture FROM jobs')).rows, [{ blueprint:legacy, architecture }])
  assert.deepEqual((await store.job(...key)).blueprint, blueprint)
  const ws = await store.workspace(owner,id)
  assert.deepEqual(ws.jobs[0]?.blueprint, blueprint)
  assert.equal(ws.versions[0]?.contentAI, true)
  const edit = randomUUID()
  await store.edit(owner,id,{ id:edit, baseId:v, files })
  assert.equal((await store.version(owner,id,edit)).contentAI,true)
  await store.restore(owner,id,v,edit)
  const next = build(v)
  assert.deepEqual((await store.submit(owner,id,next)).brief?.previousBlueprint, blueprint)
  await store.finish(owner,id,next.id,{ status:'complete', result:{ ...result, blueprint:legacy } })
  const current = await store.workspace(owner,id)
  assert.ok(current.active && !('contentAI' in current.active))
  await assert.rejects(store.startContent(owner,id,next.id,request(current.project.revision)), { status:403, code:'AI_DISABLED' })
  const copy = { id:randomUUID(), title:'副本', revision:current.project.revision, dataRevision:null }
  await store.fork(...key,copy)
  assert.equal((await store.workspace(owner,copy.id)).active?.contentAI,true)
  await store.restore(...key,next.id)
  assert.equal((await store.workspace(owner,id)).active?.contentAI,true)
  await pool.query('ALTER TABLE versions DROP COLUMN content_ai; ALTER TABLE jobs DROP COLUMN architecture')
  const upgraded = await openStore(schema)
  try {
    assert.deepEqual((await upgraded.job(...key)).blueprint,legacy)
    assert.equal((await upgraded.version(...key)).contentAI,undefined)
  } finally { await upgraded.close() }
})

test('authorization is checked on admission, poll and terminal transition', async t => {
  const { store, key } = await fixture(t)
  const [owner,id,v] = key
  const input = request(), other = randomUUID()
  await assert.rejects(store.startContent(other,id,v,input), { status:404 })
  await assert.rejects(store.startContent(owner,id,other,input), { status:409 })
  await assert.rejects(store.startContent(...key,request(1)), { status:409 })
  await store.startContent(...key,input)
  assert.equal(await store.contentCurrent(other,id,v,input.id),false)
  assert.equal(await store.finishContent(other,id,v,input.id,'complete'),false)
  assert.equal(await store.finishContent(owner,id,other,input.id,'complete'),false)
  assert.equal(await store.contentCurrent(...key,input.id),true)
  const job = build(v)
  await store.submit(owner,id,job)
  await assert.rejects(store.startContent(...key,request()), { status:409 })
  assert.equal(await store.contentCurrent(...key,input.id),false)
  await store.finish(owner,id,job.id,{ status:'stopped', message:'停止' })
  assert.equal(await store.finishContent(...key,input.id,'complete'),false)
  const fresh = request()
  await store.startContent(...key,fresh)
  await store.update(owner,id,{ revision:2, favorite:true })
  assert.equal(await store.contentCurrent(...key,fresh.id),false)
  assert.equal(await store.finishContent(...key,fresh.id,'complete'),false)
})

test('one global slot, one terminal winner, no text or workspace writes, restart expiry', async t => {
  const { store, key, pool, schema } = await fixture(t)
  const other = await create(store)
  const before = await store.workspace(key[0],key[1])
  const input = request()
  const second = await openStore(schema)
  t.after(() => second.close())
  const starts = await Promise.allSettled([store,second].map(s => s.startContent(...key,input)))
  assert.equal(starts.filter(x => x.status === 'fulfilled').length,1)
  assert.ok(starts.some(x => x.status === 'rejected' && x.reason.status === 409))
  await assert.rejects(second.startContent(...other,request()), { status:429, code:'RATE_LIMIT' })
  const ends = await Promise.all([store,second].map(s => s.finishContent(...key,input.id,'complete')))
  assert.deepEqual(ends.sort(),[false,true])
  await assert.rejects(second.startContent(...key,input), { status:409 })
  assert.deepEqual(await store.workspace(key[0],key[1]),before)
  assert.ok(!JSON.stringify((await pool.query('SELECT * FROM content_requests')).rows).includes('秘密'))
  const stale = request()
  await store.startContent(...key,stale)
  await pool.query('UPDATE content_requests SET created_at=created_at-$1',[CONTENT_TIMEOUT+1])
  assert.equal(await second.contentCurrent(...key,stale.id),false)
  await second.startContent(...other,request())
  assert.equal(await store.finishContent(...key,stale.id,'complete'),false)
  assert.equal((await pool.query('SELECT status FROM content_requests WHERE id=$1',[stale.id])).rows[0].status,'timeout')
})

test('rate limit follows owner across projects, replay protection outlives rate window', async t => {
  const { store, key, pool } = await fixture(t)
  const same = await create(store,key[0]), other = await create(store)
  const first = request()
  for (let i=0; i<CONTENT_LIMIT; i++) {
    const input = i ? request() : first
    await store.startContent(...key,input)
    assert.equal(await store.finishContent(...key,input.id,'cancelled'),true)
  }
  await assert.rejects(store.startContent(...same,request()), { status:429 })
  const input = request()
  await store.startContent(...other,input)
  await store.finishContent(...other,input.id,'failed')
  await pool.query('UPDATE content_requests SET created_at=created_at-$1',[CONTENT_WINDOW+1])
  await assert.rejects(store.startContent(...key,first), { status:409 })
  await store.startContent(...same,request())
})

test('different owners racing for the slot cannot both start, expired completion cannot publish', async t => {
  const { store, key, pool } = await fixture(t)
  const keys = [key, await create(store)]
  const inputs = [request(), request()]
  const starts = await Promise.allSettled(keys.map((k,i) => store.startContent(...k,inputs[i]!)))
  assert.equal(starts.filter(x => x.status === 'fulfilled').length,1)
  assert.ok(starts.some(x => x.status === 'rejected' && x.reason.status === 429))
  const winner = starts.findIndex(x => x.status === 'fulfilled')
  await pool.query('UPDATE content_requests SET created_at=created_at-$1',[CONTENT_TIMEOUT])
  assert.equal(await store.finishContent(...keys[winner]!,inputs[winner]!.id,'complete'),false)
  assert.deepEqual((await pool.query('SELECT status FROM content_requests')).rows,[{ status:'timeout' }])
  const loser = 1-winner
  await store.startContent(...keys[loser]!,inputs[loser]!)
})
