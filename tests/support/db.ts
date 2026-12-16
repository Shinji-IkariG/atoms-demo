import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { TestContext } from 'node:test'
import express from 'express'
import { projectApi } from '../../server/api.ts'
import { connect, openStore } from '../../server/database.ts'
import { provider } from '../../server/provider.ts'
import { createRunner } from '../../server/runner.ts'

export async function isolated() {
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const store = await openStore(schema)
  return {
    schema, store,
    async drop(closed = false) {
      if (!closed) await store.close()
      const pool = connect(schema)
      try { await pool.query('DROP SCHEMA ' + schema + ' CASCADE') } finally { await pool.end() }
    },
  }
}
export async function setup(t: TestContext, generator = provider('disabled'), options?: { trials?: boolean }) {
  const db = await isolated()
  const runner = createRunner(db.store, generator)
  const app = express()
  app.use('/api', projectApi(db.store, runner, options))
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await once(server, 'close')
    await runner.close()
    await db.drop()
  })
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('test port')
  const url = 'http://127.0.0.1:' + address.port + '/api/projects'
  const response = await fetch(url)
  if (!response.ok) throw Error('workspace init')
  const cookie = response.headers.get('set-cookie')!.split(';')[0]!
  const request = (method: string, path = '', data?: unknown, headers: Record<string, string> = {}) =>
    fetch(url + (path && '/' + path), {
      method, headers: { cookie, 'content-type': 'application/json', ...headers },
      body: data === undefined ? undefined : JSON.stringify(data),
    })
  return { request, response, runner, store: db.store, schema: db.schema }
}
