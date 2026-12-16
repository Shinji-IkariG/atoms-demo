import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import pg from 'pg'
import { provider } from '../server/provider.ts'
import { setup } from './support/db.ts'

async function emptyDirectory(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'health-'))
  t.after(() => rm(dir, { recursive:true, force:true }))
  return dir
}

function probe(response: Response) {
  return fetch(new URL('/api/health', response.url), { signal:AbortSignal.timeout(5000) })
}

for (const mode of ['disabled', 'local', 'service'] as const) {
  test(`health stays HTTP 200 when generation is unavailable (${mode})`, async t => {
    const socket = join(await emptyDirectory(t), 'agent.sock')
    if (mode === 'service') {
      // Start with an explicit empty credential environment, even on configured machines.
      const bridge = spawnSync(process.execPath, ['bridge/main.ts'], {
        env:{ BRIDGE_AUTH:'service', BRIDGE_SOCKET:socket }, encoding:'utf8', timeout:10000,
      })
      assert.ifError(bridge.error)
      assert.equal(bridge.status, 1)
      assert.match(bridge.stderr, /Service credentials required/)
    }
    const { response } = await setup(t, provider(mode, socket))
    const health = await probe(response)
    assert.equal(health.status, 200)
    assert.deepEqual(await health.json(), {
      status:'ok', generation:false, provider:mode, availability:mode === 'disabled' ? 'disabled' : 'offline',
    })
  })
}

test('health fails Compose readiness during a PostgreSQL outage and recovers', async t => {
  const { response, store, schema } = await setup(t)
  assert.equal((await probe(response)).status, 200)

  // Only the probe uses the missing PostgreSQL socket. Keep the test database running.
  const unavailable = new pg.Pool({
    host:await emptyDirectory(t), options:'-c search_path=' + schema, connectionTimeoutMillis:1000,
  })
  t.after(() => unavailable.end())
  const ping = t.mock.method(store, 'ping', async () => { await unavailable.query('SELECT 1') })
  const health = await probe(response)
  assert.equal(health.status, 503)
  assert.equal((await health.json()).code, 'UNAVAILABLE')

  ping.mock.restore()
  assert.equal((await probe(response)).status, 200)
})
