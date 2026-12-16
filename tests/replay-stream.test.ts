import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { projectApi } from '../server/api.ts'
import { openStore, type Store } from '../server/database.ts'
import type { Generator, Started } from '../server/provider.ts'
import { createRunner } from '../server/runner.ts'
import type { Job, Workspace } from '../shared/contracts.ts'
import { isolated } from './support/db.ts'
import { fixture } from './support/fixture.ts'

async function listen(store: Store, generator: Generator) {
  const runner = createRunner(store, generator)
  const api = projectApi(store, runner)
  const server = express().use('/api', api).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return {
    url: 'http://127.0.0.1:' + address.port + '/api/projects',
    events: runner.events,
    async close() {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
      await api.closeContent()
      await runner.close()
      await store.close()
    },
  }
}

// TCP chunks may split a frame or contain several snapshots.
async function* snapshots(response: Response) {
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  let buffer = ''
  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      if (frame.startsWith(':')) continue
      const match = /^id: (\d+)\ndata: (.+)$/.exec(frame)
      assert.ok(match)
      const job: Job = JSON.parse(match[2]!)
      assert.equal(Number(match[1]), job.events.length)
      yield job
    }
  }
  assert.equal(buffer, '')
}

for (const outcome of ['complete', 'failed', 'stopped'] as const) {
  test('SSE reconnect and restart after ' + outcome, { timeout: 15000 }, async t => {
    const db = await isolated()
    const ready = Promise.withResolvers<Started>()
    const release = Promise.withResolvers<void>()
    let calls = 0
    const generator: Generator = {
      ...fixture,
      async generate(input, signal, started) {
        calls++
        ready.resolve(started)
        signal.addEventListener('abort', () => release.reject(signal.reason), { once: true })
        await release.promise
        return fixture.generate(input, signal, started)
      },
    }
    let service = await listen(db.store, generator)
    t.after(async () => {
      try { await service.close() } finally { await db.drop(true) }
    })
    const id = randomUUID()
    const input = { id: randomUUID(), kind: 'build', baseId: null,
      instruction: outcome === 'failed' ? '错误测试' : '保存文字' }
    const path = '/' + id + '/jobs/' + input.id
    async function session() {
      const response = await fetch(service.url)
      assert.equal(response.status, 200)
      await response.json()
      return response.headers.get('set-cookie')!.split(';')[0]!
    }
    const owner = await session()
    const other = await session()
    const request = (suffix: string, data?: unknown, last = 0, cookie = owner) =>
      fetch(service.url + suffix, {
        method: data ? 'POST' : 'GET', body: JSON.stringify(data),
        headers: { cookie, 'content-type': 'application/json', ...(last ? { 'Last-Event-ID': String(last) } : {}) },
        signal: AbortSignal.timeout(4000),
      })
    const stream = async (last: number) => snapshots(await request(path + '/events', undefined, last))
    async function denied() {
      const response = await request(path + '/events', undefined, 1, other)
      assert.equal(response.status, 404)
      assert.doesNotMatch(await response.text(), new RegExp(input.id))
    }

    assert.equal((await request('', { id, prompt: input.instruction })).status, 201)
    const start = await request('/' + id + '/jobs', input)
    assert.equal(start.status, 202)
    const accepted: Job = await start.json()
    const progress = await ready.promise
    await denied()
    let last = 0
    for (const phase of ['discovery', 'compose'] as const) {
      const live = await stream(last)
      const current: Job = await (await request(path)).json()
      assert.deepEqual((await live.next()).value, current)
      assert.equal(current.events.length, last || accepted.events.length)
      await progress(phase)
      const next = (await live.next()).value
      assert.ok(next)
      assert.deepEqual(next.events.slice(0, -1), current.events)
      assert.equal(next.events.at(-1)?.phase, phase)
      last = next.events.length
      const removed = once(service.events, 'removeListener')
      await live.return()
      assert.equal((await removed)[0], input.id)
      assert.equal(service.events.listenerCount(input.id), 0)
    }

    await progress('review')
    const live = await stream(last)
    const resumed = (await live.next()).value
    assert.ok(resumed)
    assert.equal(resumed.events.at(-1)?.phase, 'review')
    assert.deepEqual(resumed, await (await request(path)).json())
    if (outcome === 'stopped') assert.equal((await request(path + '/stop', {})).status, 200)
    else release.resolve()
    let final = resumed
    for await (const job of live) {
      assert.equal(final.status, 'running')
      assert.ok(job.events.length > final.events.length)
      assert.deepEqual(job.events.slice(0, final.events.length), final.events)
      final = job
    }
    assert.equal(final.status, outcome)
    async function verify(cursor: number) {
      const replay = await stream(cursor)
      assert.deepEqual((await replay.next()).value, final)
      assert.equal((await replay.next()).done, true)
      assert.deepEqual(await (await request(path)).json(), final)
      const workspace: Workspace = await (await request('/' + id + '/workspace')).json()
      assert.deepEqual(workspace.jobs, [final])
      assert.deepEqual(workspace.versions.map(v => v.id), outcome === 'complete' ? [input.id] : [])
      assert.equal(service.events.listenerCount(input.id), 0)
    }
    await verify(last)
    await service.close()
    service = await listen(await openStore(db.schema), generator)
    await denied()
    await verify(final.events.length)
    assert.equal(calls, 1)
  })
}
