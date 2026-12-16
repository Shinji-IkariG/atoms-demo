import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setup as start, isolated } from './support/db.ts'
import { migrate } from '../scripts/migrate.ts'
import { openStore } from '../server/database.ts'
import { MAX_PROMPT } from '../shared/limits.ts'

async function setup(t: TestContext) {
  const { request, response } = await start(t)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { projects: [] })
  const raw = response.headers.get('set-cookie')!
  assert.match(raw, /HttpOnly/)
  assert.match(raw, /SameSite=Lax/)
  return request
}

test('a repeated create returns the original project, not a duplicate', async t => {
  const request = await setup(t)
  const payload = { id: randomUUID(), prompt: '  中文测试。\n二次输入  ' }
  const created = await request('POST', '', payload)
  assert.equal(created.status, 201)
  const { project } = await created.json()
  assert.equal(project.title, '中文测试')
  assert.equal(project.prompt, payload.prompt.trim())
  assert.equal(project.revision, 1)
  assert.equal('owner' in project, false)
  const retry = await request('POST', '', payload)
  assert.equal(retry.status, 200)
  assert.deepEqual((await retry.json()).project, project)
  assert.equal((await request('POST', '', { ...payload, prompt: '不同内容' })).status, 409)
  assert.deepEqual((await (await request('GET')).json()).projects, [project])
})

test('anonymous workspaces do not share content', async t => {
  const request = await setup(t)
  const id = randomUUID()
  await request('POST', '', { id, prompt: '我的草稿' })
  const other = { cookie: 'atoms_workspace=' + 'b'.repeat(64) }
  assert.deepEqual(await (await request('GET', '', undefined, other)).json(), { projects: [] })
  assert.equal((await request('GET', id, undefined, other)).status, 404)
  assert.equal((await request('PATCH', id, { revision: 1, title: '编辑' }, other)).status, 404)
  assert.equal((await request('POST', '', { id, prompt: '我的草稿' }, other)).status, 409)
  const direct = await request('GET', id, undefined, { cookie: '' })
  assert.equal(direct.status, 404)
  assert.equal(direct.headers.has('set-cookie'), false)
  const noSession = await request('POST', '', { id, prompt: 'test' }, { cookie: '' })
  assert.equal(noSession.status, 401)
})

test('only one simultaneous save wins and the persisted revision is returned', async t => {
  const request = await setup(t)
  const id = randomUUID()
  await request('POST', '', { id, prompt: 'first' })
  const responses = await Promise.all(['a', 'b'].map(prompt => request('PATCH', id, { prompt, revision: 1 })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  const winning = (await responses.find(r => r.ok)!.json()).project
  assert.equal(winning.revision, 2)
  const saved = await request('PATCH', id, { title: '已更新', favorite: true, revision: 2 })
  assert.equal(saved.status, 200)
  const { project } = await (await request('GET', id)).json()
  assert.equal(project.title, '已更新')
  assert.equal(project.prompt, winning.prompt)
  assert.equal(project.favorite, true)
  assert.equal(project.revision, 3)
  const retry = await request('PATCH', id, { title: '已更新', favorite: true, revision: 2 })
  assert.equal(retry.status, 200)
  assert.deepEqual((await retry.json()).project, project)
  assert.equal((await request('PATCH', id, { title: '新的标题', revision: 2 })).status, 409)
})

test('invalid bodies, unsupported routes and foreign origins are rejected cleanly', async t => {
  const request = await setup(t)
  const id = randomUUID()
  for (const body of [{ id, prompt: '  ' }, { id, prompt: 'a'.repeat(MAX_PROMPT + 1) },
    { id, prompt: 't', invalid: 'field' }, { id: 'x', prompt: 's' }]) {
    assert.equal((await request('POST', '', body)).status, 400)
  }
  assert.equal((await request('PATCH', id, { revision: 1 })).status, 400)
  assert.equal((await request('POST', '', { id, prompt: 'x'.repeat(71000) })).status, 413)
  assert.equal((await request('POST', '', { id, prompt: 't' }, { origin: 'https://example.test' })).status, 403)
  assert.equal((await request('POST', '', { id, prompt: 't' }, { 'content-type': 'text/plain' })).status, 400)
  assert.equal((await request('DELETE', id)).status, 404)
  assert.deepEqual((await (await request('GET')).json()).projects, [])
})

test('PostgreSQL reopens without losing project data', async t => {
  const first = await isolated()
  t.after(() => first.drop())
  const id = randomUUID()
  const record = await first.store.create('user', { id, prompt: '测试项目' })
  const second = await openStore(first.schema)
  t.after(second.close)
  assert.deepEqual(await second.find('user', id), record)
})

test('legacy import preserves ownership, revision, favorites, timestamp ties and is idempotent', async t => {
  const db = await isolated()
  t.after(() => db.drop())
  const dir = mkdtempSync(join(tmpdir(), 'atoms-store-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const path = join(dir, 'legacy.sqlite')
  const legacy = new DatabaseSync(path)
  legacy.exec('CREATE TABLE projects(id TEXT,owner TEXT,title TEXT,prompt TEXT,favorite INT,revision INT,createdAt INT,updatedAt INT)')
  const add = legacy.prepare('INSERT INTO projects VALUES (?,?,?,?,?,?,?,?)')
  const id = randomUUID()
  add.run(randomUUID(), 'A','第一份','第一份需求',0,3,1001,1003)
  add.run(id, 'A','第二份','第二份需求',1,4,1002,1003)
  add.run(randomUUID(), 'B','私有','私有',0,1,1000,1003)
  legacy.close()
  assert.deepEqual(await migrate(path, db.schema), { total:3, inserted:3, existing:0 })
  assert.deepEqual(await migrate(path, db.schema), { total:3, inserted:0, existing:3 })
  const rows = await db.store.list('A')
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0], { id,title:'第二份',prompt:'第二份需求',favorite:true,revision:4,createdAt:1002,updatedAt:1003,activeId:null })
  assert.equal((await db.store.list('B')).length,1)
})
