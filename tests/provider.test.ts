import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { on, once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type RequestListener, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import { provider } from '../server/provider.ts'
import type { AgentBrief, Job } from '../shared/contracts.ts'
import { setup } from './support/db.ts'

const protocol = { 'x-atoms-protocol': BRIDGE_PROTOCOL }
const prompt = '制作计数器'
const input: AgentBrief = { kind: 'plan', instruction: prompt, original: prompt, current: null }
const plan = { title: '计数器', notes: '点击增加计数' }
const started = '{"type":"started"}\n'
const result = JSON.stringify({ type: 'result', result: plan }) + '\n'

async function bridge(t: TestContext, handler?: RequestListener) {
  const dir = await mkdtemp(join(tmpdir(), 'atoms-'))
  const path = join(dir, 'agent.sock')
  const server = createServer(handler)
  t.after(async () => {
    try {
      if (server.listening) {
        const closed = once(server, 'close')
        server.close()
        server.closeAllConnections()
        await closed
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  if (handler) {
    server.listen(path)
    await once(server, 'listening')
  }
  return provider('local', path)
}

test('missing bridge socket is offline', async t => {
  const client = await bridge(t)
  assert.equal(await client.availability!(), 'offline')
  assert.equal(await client.ready(), false)
})

for (const [version, mode, state, expected] of [
  [BRIDGE_PROTOCOL, 'local', 'ready', 'ready'],
  [BRIDGE_PROTOCOL, 'local', 'busy', 'busy'],
  [BRIDGE_PROTOCOL, 'local', 'login', 'login'],
  [BRIDGE_PROTOCOL, 'local', 'limit', 'limit'],
  ['1', 'local', 'ready', 'incompatible'],
  ['2', 'local', 'ready', 'incompatible'],
  ['3', 'local', 'ready', 'incompatible'],
  [BRIDGE_PROTOCOL, 'service', 'ready', 'incompatible'],
  [BRIDGE_PROTOCOL, 'local', 'unknown', 'incompatible'],
] as const) {
  test('GET /ready v' + version + ' ' + mode + ' ' + state, async t => {
    const requests: string[] = []
    const client = await bridge(t, (req, res) => {
      requests.push(req.method + ' ' + req.url)
      res.writeHead(200, { 'x-atoms-protocol': version, 'x-atoms-availability': state }).end(mode)
    })
    assert.equal(await client.availability!(), expected)
    assert.equal(await client.ready(), expected === 'ready')
    assert.deepEqual(requests, ['GET /ready', 'GET /ready'])
  })
}

test('POST /generate sends current brief and preserves split UTF-8 across started', { timeout: 5000 }, async t => {
  let request
  let response!: ServerResponse
  const bytes = Buffer.from(started + result)
  const split = bytes.indexOf('计') + 1
  const client = await bridge(t, async (req, res) => {
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) body += chunk
    request = [req.method, req.url, req.headers['x-atoms-provider'], req.headers['x-atoms-protocol'],
      req.headers['content-type'], body]
    response = res
    res.writeHead(200, protocol).write(bytes.subarray(0, split))
  })
  let calls = 0
  const output = await client.generate(input, t.signal, async () => {
    calls++
    // Wait for the client to consume the first chunk before completing the Chinese character.
    response.end(bytes.subarray(split))
  })
  assert.deepEqual(request, ['POST', '/generate', 'local', BRIDGE_PROTOCOL, 'application/json', JSON.stringify(input)])
  assert.equal(calls, 1)
  assert.deepEqual(output, plan)
})

for (const [status, version, body, message] of [
  [429, BRIDGE_PROTOCOL, '', /已有两个任务/],
  [426, BRIDGE_PROTOCOL, '', /版本或模式/],
  [200, '1', started + result, /版本已变更/],
  [200, '3', started + result, /版本已变更/],
  [200, BRIDGE_PROTOCOL, result.slice(0, -1), /连接已中断/],
  [200, BRIDGE_PROTOCOL, result + '{"type":', /连接已中断/],
  [200, BRIDGE_PROTOCOL, 'invalid\n', /格式不完整/],
  [200, BRIDGE_PROTOCOL, '{"type":"result","result":{}}\n', /返回内容不完整/],
  [200, BRIDGE_PROTOCOL, '{"type":"error","reason":"login"}\n', /登录不可用/],
] as const) {
  test('generate ' + status + ' ' + message + ' (' + body.length + ' chars)', async t => {
    const client = await bridge(t, (_, res) => {
      res.writeHead(status, { 'x-atoms-protocol': version }).end(body)
    })
    let calls = 0
    await assert.rejects(client.generate(input, t.signal, async () => { calls++ }),
      { status: 503, code: 'UNAVAILABLE', message })
    assert.equal(calls, 0)
  })
}

for (const cancel of [true, false]) {
  test(cancel ? 'abort closes the bridge stream' : 'bridge disconnect rejects generation', { timeout: 5000 }, async t => {
    const controller = new AbortController()
    const closed = Promise.withResolvers<void>()
    let response!: ServerResponse
    const client = await bridge(t, (_, res) => {
      response = res
      res.once('close', closed.resolve)
      res.writeHead(200, protocol).write(started)
    })
    let calls = 0
    await assert.rejects(client.generate(input, controller.signal, async () => {
      calls++
      if (cancel) controller.abort()
      else response.destroy()
    }), error => {
      if (!cancel) {
        assert.equal((error as NodeJS.ErrnoException).code, 'ECONNRESET')
        return true
      }
      // Node may wrap AbortError in ECONNRESET after response headers arrive.
      assert.equal(controller.signal.aborted, true)
      while (error instanceof Error && error !== controller.signal.reason) error = error.cause
      assert.equal(error, controller.signal.reason)
      return true
    })
    assert.equal(calls, 1)
    await closed.promise
  })
}

test('a build job persists stages from the local bridge', async t => {
  const client = await bridge(t, (req, res) => {
    if (req.url === '/ready') {
      res.writeHead(200, { ...protocol, 'x-atoms-availability': 'ready' }).end('local')
      return
    }
    req.resume()
    const files = { html: '<output>0</output>', css: '', js: '' }
    res.writeHead(200, protocol).end(started + JSON.stringify({ type: 'result', result: { ...plan, files } }) + '\n')
  })
  const { request, runner } = await setup(t, client)
  const id = randomUUID()
  const jobId = randomUUID()
  assert.equal((await request('POST', '', { id, prompt })).status, 201)
  const events = on(runner.events, jobId, { signal: AbortSignal.timeout(5000) })
  try {
    const submit = await request('POST', id + '/jobs', { id: jobId, kind: 'build', instruction: prompt, baseId: null })
    assert.equal(submit.status, 202)
    for await (const _event of events) {
      const job: Job = await (await request('GET', id + '/jobs/' + jobId)).json()
      if (job.status === 'running') continue
      assert.equal(job.status, 'complete')
      assert.deepEqual(job.events.map(e => e.stage), ['accepted', 'generating', 'checking', 'complete'])
      assert.equal(job.notes, plan.notes)
      return
    }
    assert.fail('Missing terminal job event')
  } finally {
    await events.return!()
  }
})
