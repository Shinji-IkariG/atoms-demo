import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createConnection, createServer, type Socket } from 'node:net'
import { test, type TestContext } from 'node:test'
import { setup } from './support/db.ts'

async function proxiedWorkspace(t: TestContext) {
  const { PGHOST, PGPORT, PG_LOCAL_PORT } = process.env
  const port = Number(PGPORT || PG_LOCAL_PORT || 55432)
  const host = PGHOST || '127.0.0.1'
  const sockets = new Set<Socket>()
  const fault = { offline:false, tag:'' }
  const proxy = createServer(client => {
    if (fault.offline) return client.destroy()
    const db = createConnection(host.startsWith('/') ? { path:host + '/.s.PGSQL.' + port } : { host, port })
    sockets.add(client)
    const close = () => {
      sockets.delete(client)
      client.destroy()
      db.destroy()
    }
    for (const socket of [client, db]) socket.on('error', close).on('close', close)
    client.pipe(db)
    // Match the PostgreSQL CommandComplete tag even across TCP chunks.
    // Drop the response before the client can see ReadyForQuery.
    let tail = ''
    db.on('data', (chunk: Buffer) => {
      if (fault.tag) {
        const data = tail + chunk.toString('latin1')
        if (data.includes(fault.tag + '\0')) {
          fault.tag = ''
          return close()
        }
        tail = data.slice(-fault.tag.length)
      } else tail = ''
      client.write(chunk)
    })
  })
  proxy.listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    await new Promise<void>(resolve => proxy.close(() => resolve()))
  })
  const address = proxy.address()
  assert.ok(address && typeof address !== 'string')
  // Only the application pool captures the proxy endpoint. Cleanup connects directly.
  process.env.PGHOST = '127.0.0.1'
  process.env.PGPORT = String(address.port)
  try {
    const workspace = await setup(t)
    const health = () => fetch(new URL('/api/health', workspace.response.url), { signal:AbortSignal.timeout(6000) })
    return { ...workspace, fault, health }
  } finally {
    if (PGHOST === undefined) delete process.env.PGHOST
    else process.env.PGHOST = PGHOST
    if (PGPORT === undefined) delete process.env.PGPORT
    else process.env.PGPORT = PGPORT
  }
}

async function unavailable(response: Response) {
  assert.equal(response.status, 503)
  assert.deepEqual(await response.json(), { code:'UNAVAILABLE', message:'项目服务暂时不可用，请稍后重试。' })
}

test('pool recovers after a lost insert response and failed reconnects without duplicating a draft', async t => {
  const { request, health, fault } = await proxiedWorkspace(t)
  const input = { id:randomUUID(), prompt:'List' }
  const create = () => request('POST', '', input)
  assert.equal((await health()).status, 200)

  // PostgreSQL completed the insert but the caller never received its result.
  fault.tag = 'INSERT 0 1'
  await unavailable(await create())
  assert.equal(fault.tag, '')
  fault.offline = true
  await unavailable(await health())
  await unavailable(await create())
  fault.offline = false

  assert.equal((await health()).status, 200)
  const read = await request('GET', input.id)
  assert.equal(read.status, 200)
  const { project } = await read.json()
  assert.equal(project.prompt, input.prompt)
  assert.equal(project.id, input.id)
  const replay = await create()
  assert.equal(replay.status, 200)
  assert.deepEqual(await replay.json(), { project })
  assert.deepEqual(await (await request('GET')).json(), { projects:[project] })
  assert.equal((await request('PATCH', input.id, { revision:project.revision, title:'Checklist' })).status, 200)
  assert.equal((await (await request('GET', input.id)).json()).project.title, 'Checklist')
})

test('pool reconnects after a lost update and safely replays a lost commit response', async t => {
  const { request, health, fault } = await proxiedWorkspace(t)
  const id = randomUUID()
  const create = await request('POST', '', { id, prompt:'List' })
  assert.equal(create.status, 201)
  const { project } = await create.json()
  const patch = () => request('PATCH', id, { revision:project.revision, title:'Checklist' })
  assert.equal((await health()).status, 200)

  // The UPDATE ran inside the transaction, but the connection dies before COMMIT.
  fault.tag = 'UPDATE 1'
  await unavailable(await patch())
  assert.equal(fault.tag, '')
  fault.offline = true
  await unavailable(await health())
  await unavailable(await patch())
  fault.offline = false
  assert.equal((await health()).status, 200)
  assert.deepEqual(await (await request('GET', id)).json(), { project })

  // The retry commits, but the caller cannot tell whether it succeeded.
  fault.tag = 'COMMIT'
  await unavailable(await patch())
  assert.equal(fault.tag, '')
  assert.equal((await health()).status, 200)
  const { project:saved } = await (await request('GET', id)).json()
  assert.equal(saved.title, 'Checklist')
  assert.equal(saved.revision, project.revision + 1)
  const replay = await patch()
  assert.equal(replay.status, 200)
  assert.deepEqual(await replay.json(), { project:saved })
  assert.deepEqual(await (await request('GET')).json(), { projects:[saved] })
})
