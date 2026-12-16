import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import test from 'node:test'
import { checkBridge, checkComposeWeb, checkWeb, doctor, readProbe } from '../scripts/doctor.ts'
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

test('service requires an explicit match for both Web and bridge', () => {
  const keyWeb = { ...ready, body: JSON.stringify({ ...web, provider: 'service' }) }
  assert.equal(checkWeb(keyWeb, false, 'service'), null)
  assert.ok(checkWeb({ ...ready, body: JSON.stringify(web) }, false, 'service'))
  assert.ok(checkBridge(ready, 'service'))
  assert.equal(checkBridge({ ...ready, body: 'service' }, 'service'), null)
})

test('Web and bridge give the correct authentication advice for each provider', () => {
  const auth = { ...headers, 'x-atoms-availability': 'login' }
  for (const provider of ['local', 'service'] as const) {
    const body = JSON.stringify({ ...web, provider, availability: 'login', generation: false })
    const issue = checkWeb({ ...ready, body }, false, provider)
    assert.ok(issue)
    assert.equal(checkBridge({ status: 200, headers: auth, body: provider }, provider), issue)
    if (provider === 'service') {
      assert.match(issue, /OPENAI_API_KEY_FILE.*读取权限.*密钥授权.*重启连接服务/)
      assert.doesNotMatch(issue, /登录/)
    } else assert.equal(issue, '请检查登录状态。')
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
  for (const args of [['--service', '--basic'], ['--service', '--service'], ['--compose', '--bridge-only'], ['']])
    assert.equal(await doctor(args, {}, log), 2)
})

test('bridge-only sends GET, fails closed and bounds response size and time', async t => {
  const dir = await mkdtemp('./.doctor-')
  const socketPath = dir + '/agent.sock'
  let scenario = 'ready'
  const server = createServer((req, res) => {
    assert.equal(req.method, 'GET')
    assert.equal(req.url, '/ready')
    if (scenario === 'service') {
      assert.equal(req.headers['x-atoms-provider'], 'service')
      res.writeHead(200, headers)
      res.end('service')
      return
    }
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
  scenario = 'service'
  assert.equal(await doctor(['--bridge-only', '--service'], { BRIDGE_SOCKET: socketPath }, () => {}), 0)
  scenario = 'old'
  assert.equal(await run(), 1)
  scenario = 'bad'
  assert.equal(await run(), 1)
  scenario = 'large'
  await assert.rejects(readProbe({ socketPath }), /oversize/)
  scenario = 'timeout'
  await assert.rejects(readProbe({ socketPath }, 50), { name: 'AbortError' })
})

test('Compose requires one running Web in this directory with exact port and read-only bridge', () => {
  const id = 'a'.repeat(64)
  const root = process.cwd()
  const binding = { HostIp: '127.0.0.1', HostPort: '11702' }
  const mount = ['/run/atoms', 'bind', root + '/.local/bridge', false]
  const fields = ['demo', root, 'web', 'running', [binding], mount]
  function check(data: unknown[], port = '11702', ids = id) {
    return checkComposeWeb('demo', port, (...args) => {
      if (args[0] === 'ps') {
        assert.ok(args.includes('label=com.docker.compose.project=demo'))
        assert.ok(args.includes('label=com.docker.compose.service=web'))
        return ids
      }
      assert.deepEqual(args.slice(0, 3), ['container', 'inspect', '--format'])
      assert.equal(args.at(-1), id)
      assert.match(args[3]!, /5173\/tcp/)
      assert.doesNotMatch(args[3]!, /\.Env/)
      return JSON.stringify(data)
    })
  }
  assert.equal(check(fields), null)
  assert.ok(check(fields, '21015'))
  assert.ok(check(fields, '11702', ''))
  assert.ok(check(fields, '11702', id + '\n' + id))
  for (const [i, value] of ['other', '/other', 'db', 'exited', [{ ...binding, HostIp: '0.0.0.0' }],
    mount.with(3, true)].entries()) assert.ok(check(fields.with(i, value)))
  for (const wrong of [mount.with(0, '/else'), mount.with(1, 'volume'), mount.with(2, '/else')])
    assert.ok(check(fields.with(5, wrong)))
  assert.ok(check(fields.slice(0, 5)))
  assert.ok(check([...fields, ['/run/atoms/agent.sock']]))
})
