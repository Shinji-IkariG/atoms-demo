import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request, type IncomingMessage } from 'node:http'
import { join, resolve } from 'node:path'
import { text } from 'node:stream/consumers'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'

const headers = { 'x-atoms-provider': 'local', 'x-atoms-protocol': BRIDGE_PROTOCOL }
const body = (mode: string) => JSON.stringify({ instruction: 'private-instruction', input: 'private-input fixture-' + mode })
const success = [{ type: 'started' }, { type: 'result', result: { text: 'done' } }]

async function bridge(t: TestContext, auth = 'local') {
  await mkdir(resolve('.local/tmp'), { recursive: true, mode: 0o700 })
  const dir = await mkdtemp(resolve('.local/tmp/b-'))
  const home = join(dir, 'home'), socketPath = join(dir, 's'), calls = join(dir, 'calls')
  await mkdir(home)
  await writeFile(calls, '')
  const serviceValue = randomUUID()
  const child = spawn(process.execPath, [
    '--permission', '--allow-fs-read=*', '--allow-fs-write=' + dir,
    '--import', new URL('./support/fake-content-sdk.ts', import.meta.url).href,
    fileURLToPath(new URL('../bridge/main.ts', import.meta.url)),
  ], {
    cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
    env: { HOME: home, TMPDIR: dir, BRIDGE_SOCKET: socketPath, BRIDGE_AUTH: auth,
      ...(auth === 'service' ? { OPENAI_API_KEY: serviceValue } : {}) },
  })
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill('SIGKILL')
    await closed
    await rm(dir, { recursive: true, force: true })
    assert.ok(!logs.includes(serviceValue) && !/private-|fixture-/.test(logs), 'bridge leaked private data')
  })
  await Promise.race([
    once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) }),
    closed.then(() => assert.fail('bridge exited before readiness')),
  ])
  assert.ok(logs.includes('Codex bridge ready'), 'missing bridge readiness message')

  function post(payload: string, fields: Record<string, string> = headers, path = '/content') {
    return new Promise<IncomingMessage>((done, fail) => {
      const req = request({ socketPath, path, method: 'POST', headers: fields, agent: false }, done)
      req.on('error', fail)
      req.setTimeout(5000, () => req.destroy(Error('bridge stalled')))
      req.end(payload)
    })
  }
  async function response(res: IncomingMessage, status: number) {
    assert.equal(res.statusCode, status)
    assert.equal(res.headers['x-atoms-protocol'], BRIDGE_PROTOCOL)
    const data = await text(res)
    if (status !== 200) return assert.equal(data, '')
    assert.equal(res.headers['content-type'], 'application/x-ndjson')
    return data.trimEnd().split('\n').map(line => JSON.parse(line))
  }
  async function started(res: IncomingMessage, initialPhase?: string) {
    assert.equal(res.statusCode, 200)
    const stream = res.iterator({ destroyOnReturn: false })
    // A single HTTP chunk may carry both started and its initial phase.
    const expected = [{type:'started'},...(initialPhase ? [{type:'phase',phase:initialPhase}] : [])]
    let buffer=''
    for(const entry of expected) {
      while(!buffer.includes('\n')) {
        const next=await stream.next()
        assert.equal(next.done,false)
        buffer+=String(next.value)
      }
      const end=buffer.indexOf('\n')
      assert.deepEqual(JSON.parse(buffer.slice(0,end)),entry)
      buffer=buffer.slice(end+1)
    }
    await stream.return?.()
  }
  return { socketPath, child, closed, post, response, started, trace: () => readFile(calls, 'utf8') }
}

test('shutdown releases an unfinished build upload without launching the SDK', async t => {
  const { socketPath, child, closed, post, response, trace } = await bridge(t)
  const pending = request({ socketPath, path:'/generate', method:'POST', headers, agent:false })
  pending.on('error', () => {})
  t.after(() => { pending.destroy() })
  await new Promise<void>((resolve,reject) => {
    pending.write('{"kind":"plan",', error => error ? reject(error) : resolve())
  })
  // Ensure that the unfinished upload was accepted. The normal response from
  // a second request is an ordering barrier on the private test server.
  await response(await post('{}', headers, '/generate'), 400)
  child.kill('SIGTERM')
  const result = await Promise.race([closed, delay(3000, null, {ref:false})])
  assert.deepEqual(result, [0,null])
  assert.equal(await trace(), '')
})

test('content reserves one of two shared slots and disconnect cancels both kinds of work', async t => {
  const { post, started, response, trace } = await bridge(t)
  const content = await post(body('hold'))
  await started(content)
  await response(await post(body('extra')), 429)
  const plan = JSON.stringify({ kind: 'plan', instruction: 'fixture-hold', original: 'plan', current: null })
  const generation = await post(plan, headers, '/generate')
  await started(generation,'discovery')
  await response(await post(plan, headers, '/generate'), 429)
  assert.equal(await trace(), 'call\ncall\n')
  content.destroy()
  generation.destroy()
  for (let i = 0; i < 200 && !(await trace()).endsWith('abort\nabort\n'); i++) await delay(10)
  assert.equal(await trace(), 'call\ncall\nabort\nabort\n')
  // The adapter still has asynchronous temporary directory cleanup after abort.
  for (let i = 0; i < 200; i++) {
    const probe = await post(body('ok'))
    if (probe.statusCode === 200) {
      assert.deepEqual(await response(probe, 200), success)
      assert.equal(await trace(), 'call\ncall\nabort\nabort\ncall\n')
      return
    }
    await response(probe, 429)
    await delay(10)
  }
  assert.fail('content slot remained occupied')
})

test('service credentials cannot enable content', async t => {
  const { post, response, trace } = await bridge(t, 'service')
  await response(await post(body('ok'), { ...headers, 'x-atoms-provider': 'service' }), 404)
  assert.equal(await trace(), '')
})

test('authorization, protocol and malformed uploads fail before SDK dispatch', async t => {
  const { post, response, trace } = await bridge(t)
  await response(await post(body('ok'), {}), 404)
  await response(await post(body('ok'), { ...headers, 'x-atoms-provider': 'service' }), 404)
  await response(await post(body('ok'), { ...headers, 'x-atoms-protocol': '5' }), 426)
  await response(await post('{"input":"private-input"'), 400)
  await response(await post(JSON.stringify({ instruction: 'private-instruction', input: '   ' })), 400)
  await response(await post('x'.repeat(32769)), 413)
  assert.equal(await trace(), '')
  assert.deepEqual(await response(await post(body('ok')), 200), success)
})

test('errors are redacted, never retried and release the slot just like success', async t => {
  const { post, response, trace } = await bridge(t)
  let expected = ''
  for (const [mode, reason] of [['login', 'login'], ['invalid', 'provider'], ['tool', 'provider'],
    ['timeout', 'timeout']] as const) {
    assert.deepEqual(await response(await post(body(mode)), 200), [{ type: 'started' }, { type: 'error', reason }])
    expected += mode === 'timeout' ? 'call\nabort\n' : 'call\n'
    assert.equal(await trace(), expected)
    assert.deepEqual(await response(await post(body('ok')), 200), success)
    expected += 'call\n'
    assert.equal(await trace(), expected)
  }
})
