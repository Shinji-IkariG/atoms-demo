import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type RequestListener } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import { provider } from '../server/provider.ts'
import { ApiError } from '../server/problem.ts'

const brief = { instruction: ' 翻译\n', input: '\tprivate ' }
const protocol = { 'x-atoms-protocol': BRIDGE_PROTOCOL }
const started = '{"type":"started"}\n'
const result = '{"type":"result","result":{"text":" 译文 "}}\n'

async function peer(t: TestContext, handler: RequestListener) {
  const dir = await mkdtemp(join(tmpdir(), 'c-'))
  const path = join(dir, 's')
  const server = createServer(handler)
  t.after(async () => {
    server.closeAllConnections()
    await server[Symbol.asyncDispose]()
    await rm(dir, { recursive: true, force: true })
  })
  server.listen(path)
  await once(server, 'listening')
  return provider('local', path).generateContent!
}

test('only local exposes content and invalid input never reaches transport', async t => {
  for (const mode of ['disabled', 'service'] as const) assert.equal(provider(mode).generateContent, undefined)
  const generate = await peer(t, () => assert.fail('unexpected request'))
  const extra = { ...brief, project: 'private' }
  for (const input of [extra, { ...brief, input: ' ' }]) {
    await assert.rejects(generate(input, t.signal), { status: 400, code: 'INVALID_REQUEST' })
  }
})

test('POST /content sends only the exact brief and accepts optional started and split UTF-8', async t => {
  let calls = 0
  const generate = await peer(t, async (req, res) => {
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) body += chunk
    assert.deepEqual([req.method, req.url, req.headers['x-atoms-provider'], req.headers['x-atoms-protocol'], body],
      ['POST', '/content', 'local', BRIDGE_PROTOCOL, JSON.stringify(brief)])
    const bytes = Buffer.from((calls++ ? started : '') + result)
    const split = bytes.indexOf('译') + 1
    res.writeHead(200, protocol).write(bytes.subarray(0, split))
    setImmediate(() => res.end(bytes.subarray(split)))
  })
  for (let i = 0; i < 2; i++) assert.equal(await generate(brief, t.signal), ' 译文 ')
  assert.equal(calls, 2)
})

test('content errors are bounded and never echo private data', async t => {
  const cases: [number, string, string, number, string][] = [
    [429, BRIDGE_PROTOCOL, 'private', 429, 'RATE_LIMIT'],
    [500, BRIDGE_PROTOCOL, 'private', 503, 'UNAVAILABLE'],
    [200, '5', result, 503, 'UNAVAILABLE'],
    [200, BRIDGE_PROTOCOL, started + '{"type":"error","reason":"timeout"}\n', 504, 'TIMEOUT'],
  ]
  for (const body of [started, result.slice(0,-1), result + result, result + 'private', 'private\n',
    '{"type":"error","reason":"private"}\n', result.replace('译文', 'private'.repeat(900)),
    result.replace('译文', '\\u202e'), ' '.repeat(50000) + result]) {
    cases.push([200, BRIDGE_PROTOCOL, body, 503, 'UNAVAILABLE'])
  }
  let calls = 0
  const generate = await peer(t, (req, res) => {
    req.resume()
    const [status, version, body] = cases[calls++]!
    res.writeHead(status, { 'x-atoms-protocol': version }).end(body)
  })
  for (const [, , , status, code] of cases) {
    await assert.rejects(generate(brief, t.signal), e => e instanceof ApiError &&
      e.status === status && e.code === code && !e.message.includes('private'))
  }
  assert.equal(calls, cases.length)
})

test('cancel after started closes socket and hides abort reason', { timeout: 5000 }, async t => {
  const controller = new AbortController()
  const closed = Promise.withResolvers<void>()
  const generate = await peer(t, (req, res) => {
    req.resume()
    res.once('close', closed.resolve)
    res.writeHead(200, protocol).write(started, () => controller.abort(Error('private')))
  })
  await assert.rejects(generate(brief, controller.signal), e => e instanceof ApiError && !e.message.includes('private'))
  await closed.promise
})
