import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import express from 'express'
import { projectApi } from '../server/api.ts'
import { openStore } from '../server/database.ts'
import { MAX_PROMPT } from '../shared/limits.ts'

async function setup(t: TestContext) {
  const store = openStore(':memory:')
  const app = express()
  app.use('/api', projectApi(store))
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    server.close()
    await once(server, 'close')
    store.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port + '/api/projects'
  const response = await fetch(url)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { projects: [] })
  const raw = response.headers.get('set-cookie')!
  assert.match(raw, /HttpOnly/)
  assert.match(raw, /SameSite=Lax/)
  const cookie = raw.split(';')[0]!
  return (method: string, id = '', data?: unknown, headers: Record<string, string> = {}) =>
    fetch(url + (id && '/' + id), {
      method, headers: { cookie, 'content-type': 'application/json', ...headers },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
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

test('project data survives reopening the SQLite file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atoms-store-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const path = join(dir, 'db.sqlite')
  const first = openStore(path)
  const id = randomUUID()
  const record = first.create('user', { id, prompt: '测试项目' })
  first.close()
  const second = openStore(path)
  assert.deepEqual(second.find('user', id), record)
  second.close()
})
