import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import express from 'express'
import { projectApi } from '../server/api.ts'
import { openStore } from '../server/database.ts'
import type { SaveState, Workspace } from '../shared/contracts.ts'
import { setup } from './support/db.ts'
import { fixture } from './support/fixture.ts'

async function pages(t: TestContext) {
  const { request, schema, response } = await setup(t, fixture)
  const id = randomUUID()
  const created = await request('POST', 'from-example', { id, key: 'cups' })
  assert.equal(created.status, 201)
  const versionId: string = (await created.json()).project.activeId

  // A separate API instance forces retries through a different PostgreSQL pool.
  const second = await openStore(schema)
  const server = express().use('/api', projectApi(second)).listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
    await second.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const cookie = response.headers.get('set-cookie')!.split(';')[0]!
  const url = 'http://127.0.0.1:' + address.port + '/api/projects/' + id
  const a = (input: SaveState) => request('PUT', id + '/data', input)
  const b = (input: SaveState) => fetch(url + '/data', {
    method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  const read = async (page: 'a' | 'b' = 'b'): Promise<Workspace> => {
    const result = page === 'a' ? await request('GET', id + '/workspace') : await fetch(url + '/workspace', { headers: { cookie } })
    assert.equal(result.status, 200)
    return result.json()
  }
  return { a, b, read, request, id, versionId }
}

test('a lost save response can be recovered across connections, only by its owner', async t => {
  const { a, b, read, request, id, versionId } = await pages(t)
  const input = { versionId, revision: 0, values: { rows: [{ name: 'alpha', done: false }] } }
  const lost = await a(input)
  assert.equal(lost.status, 200)
  await lost.body!.cancel()
  const retry = await b(input)
  assert.equal(retry.status, 200)
  const expected = { revision: 1, values: input.values }
  assert.deepEqual(await retry.json(), expected)

  const other = { cookie: 'atoms_workspace=' + 'b'.repeat(64) }
  const missing = await request('GET', randomUUID() + '/workspace', undefined, other)
  assert.equal(missing.status, 404)
  const error = await missing.json()
  for (const result of [
    await request('PUT', id + '/data', input, other),
    await request('GET', id + '/workspace', undefined, other),
    await request('GET', id + '/versions/' + versionId, undefined, other),
  ]) {
    assert.equal(result.status, 404)
    assert.deepEqual(await result.json(), error)
  }
  assert.deepEqual((await read()).data, expected)
})

test('equal saves converge, competing values conflict and a late retry cannot claim a later identical snapshot', async t => {
  const { a, b, read, versionId } = await pages(t)
  const initial = { versionId, revision: 0, values: { rows: ['a'], count: 1 } }
  const [late, immediate] = await Promise.all([a(initial), b({ ...initial, values: { count: 1, rows: ['a'] } })])
  const first = { revision: 1, values: initial.values }
  assert.deepEqual(await immediate.json(), first)
  const left = { ...initial, revision: 1, values: { rows: ['a', 'b'], count: 2 } }
  const right = { ...left, values: { rows: ['b', 'a'], count: 2 } }
  const [one, two] = await Promise.all([a(left), b(right)])
  assert.deepEqual([one.status, two.status].sort(), [200, 409])
  const winner = one.ok ? left : right
  const current = { revision: 2, values: winner.values }
  assert.deepEqual(await (one.ok ? one : two).json(), current)
  assert.deepEqual(await late.json(), first)
  const recovered = await read(one.ok ? 'b' : 'a')
  assert.deepEqual(recovered.data, current)

  const restored = await (one.ok ? b : a)({ ...initial, revision: recovered.data.revision })
  const third = { revision: 3, values: initial.values }
  assert.deepEqual(await restored.json(), third)
  assert.equal((await a(initial)).status, 409)
  assert.equal((await b(winner)).status, 409)
  assert.deepEqual((await read()).data, third)
})

test('switching versions gates retries and preserves the latest project records on restore', async t => {
  const { a, b, read, request, id, versionId } = await pages(t)
  const initial = { versionId, revision: 0, values: { rows: ['a'] } }
  assert.equal((await a(initial)).status, 200)
  const files = (await read()).active!.files
  const next = randomUUID()
  const edit = await request('POST', id + '/edits', {
    id: next, baseId: versionId, files: { ...files, css: files.css + '\nmain{color:blue}' },
  })
  assert.equal(edit.status, 200)
  assert.equal((await b(initial)).status, 409)
  const update = { versionId: next, revision: 1, values: { rows: ['a', 'b'] } }
  assert.equal((await b(update)).status, 200)
  const restore = await request('POST', id + '/versions/' + versionId + '/restore', { baseId: next })
  assert.equal(restore.status, 200)
  assert.equal((await a(update)).status, 409)
  assert.equal((await b(initial)).status, 409)
  const workspace = await read()
  assert.equal(workspace.active?.id, versionId)
  assert.deepEqual(workspace.active.files, files)
  assert.deepEqual(workspace.data, { revision: 2, values: update.values })
})
