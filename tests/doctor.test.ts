import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import test from 'node:test'
import { checkBridge, checkWeb, doctor, readProbe } from '../scripts/doctor.ts'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'

const headers = { 'x-atoms-protocol': BRIDGE_PROTOCOL, 'x-atoms-availability': 'ready' }
const ready = { status: 200, headers, body: 'local' }
const web = { status: 'ok', provider: 'local', availability: 'ready', generation: true }

test('Web requires the exact mode, availability and boolean generation even on 200', () => {
  const reply = (patch: object) => ({ ...ready, body: JSON.stringify({ ...web, ...patch }) })
  assert.equal(checkWeb(reply({}), false), null)
  const basic = reply({ provider: 'disabled', availability: 'disabled', generation: false })
  assert.equal(checkWeb(basic, true), null)
  assert.ok(checkWeb(basic, false))
  assert.ok(checkWeb(reply({}), true))
  assert.ok(checkWeb({ ...reply({}), status: 503 }, false))
  assert.ok(checkWeb(ready, false))
  for (const patch of [{ status: 'failed' }, { provider: 'service' }, { generation: 'true' },
    { generation: false }, { availability: 'offline' }, { availability: 'incompatible' }]) {
    assert.ok(checkWeb(reply(patch), false))
  }
})

test('bridge validates status, exact body, protocol and availability', () => {
  assert.equal(checkBridge(ready), null)
  for (const body of ['local\n', 'service', '']) assert.ok(checkBridge({ ...ready, body }))
  assert.ok(checkBridge({ ...ready, status: 503 }))
  assert.ok(checkBridge({ ...ready, headers: {} }))
  for (const state of ['busy', 'limit', 'login', '', 'unknown']) {
    assert.ok(checkBridge({ ...ready, headers: { ...headers, 'x-atoms-availability': state } }))
  }
})

test('reject remote targets and unknown options without echoing input', async () => {
  const log = (line: string) => assert.ok(!line.includes('private'))
  for (const PORT of ['private:5173', '0', '65536', '5173/private']) {
    assert.equal(await doctor([], { PORT }, log), 2)
  }
  assert.equal(await doctor(['--private'], {}, log), 2)
})

test('bridge-only sends GET, fails closed and bounds response size and time', async t => {
  const dir = await mkdtemp('./.doctor-')
  const socketPath = dir + '/agent.sock'
  let scenario = 'ready'
  const server = createServer((req, res) => {
    assert.equal(req.method, 'GET')
    assert.equal(req.url, '/ready')
    if (scenario === 'timeout') return
    res.writeHead(200, { ...headers, 'x-atoms-protocol': scenario === 'old' ? 'private' : BRIDGE_PROTOCOL })
    res.end(scenario === 'large' ? 'x'.repeat(5000) : scenario === 'bad' ? 'private' : 'local')
  })
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await rm(dir, { recursive: true, force: true })
  })
  server.listen(socketPath)
  await once(server, 'listening')
  const run = () => doctor(['--bridge-only'], { BRIDGE_SOCKET: socketPath },
    line => assert.ok(!line.includes('private')))
  assert.equal(await run(), 0)
  scenario = 'old'
  assert.equal(await run(), 1)
  scenario = 'bad'
  assert.equal(await run(), 1)
  scenario = 'large'
  await assert.rejects(readProbe({ socketPath }), /oversize/)
  scenario = 'timeout'
  await assert.rejects(readProbe({ socketPath }, 50), { name: 'AbortError' })
})
