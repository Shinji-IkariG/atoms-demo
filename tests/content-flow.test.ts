import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { connect } from '../server/database.ts'
import { provider } from '../server/provider.ts'
import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import { setup } from './support/db.ts'

async function bridge(t: TestContext) {
  await mkdir(resolve('.local/tmp'), { recursive:true, mode:0o700 })
  const dir = await mkdtemp(resolve('.local/tmp/f-'))
  const socket = join(dir, 's'), log = join(dir, 'trace')
  await writeFile(log, '')
  const child = spawn(process.execPath, [
    '--permission', '--allow-fs-read=*', '--allow-fs-write=' + dir,
    '--import', new URL('./support/content-flow-sdk.ts', import.meta.url).href,
    fileURLToPath(new URL('../bridge/main.ts', import.meta.url)),
  ], {
    cwd:dir, stdio:['ignore','pipe','inherit'],
    env:{ HOME:dir, TMPDIR:dir, BRIDGE_SOCKET:socket, BRIDGE_AUTH:'local' },
  })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill('SIGKILL')
    await closed
    await rm(dir, { recursive:true, force:true })
  })
  const [message] = await Promise.race([
    once(child.stdout, 'data', { signal:AbortSignal.timeout(5000) }),
    closed.then(() => assert.fail('bridge exited before ready')),
  ])
  assert.match(String(message), /Codex bridge ready/)
  return { socket, trace:() => readFile(log, 'utf8') }
}

async function eventually(check: () => Promise<boolean>) {
  const end = Date.now() + 5000
  while (!await check()) {
    assert.ok(Date.now() < end, 'expected SDK or database state was not reached')
    await delay(10)
  }
}

for (const status of ['cancelled','timeout']) {
  test('HTTP through local bridge: ' + status + ' is terminal', { timeout:15000 }, async t => {
    const { socket, trace } = await bridge(t)
    const { store, schema, response, request } = await setup(t, provider('local', socket))
    const pool = connect(schema)
    t.after(() => pool.end())
    const cookie = response.headers.get('set-cookie')!.split(';')[0]!
    const owner = createHash('sha256').update(cookie.split('=')[1]!).digest('hex')
    const project = randomUUID(), version = randomUUID()
    await store.create(owner, { id:project, prompt:'编辑器' })
    await store.submit(owner, project, { id:version, kind:'build', baseId:null, instruction:'创建' })
    await store.finish(owner, project, version, { status:'complete', result:{
      title:'编辑器', notes:'完成', files:{ html:'<main>编辑器</main>', css:'', js:'' },
      blueprint:{ goal:'编辑', steps:['写'], storage:'暂存', checks:['读'], limits:[], questions:[],
        architecture:{ audience:'作者', modules:['编辑器'], flow:'写作', recovery:'保留',
          ai:{ purpose:'改写', input:'原文', output:'新稿' } } },
    } })
    const saved = await request('PUT', project + '/data', { versionId:version, revision:0, values:{ draft:'旧稿' } })
    assert.equal(saved.status, 200)
    const workspace = () => store.workspace(owner, project)
    const before = await workspace()
    assert.equal(before.active?.contentAI, true)
    const body = { id:randomUUID(), confirmed:true, revision:before.project.revision, instruction:'hold', input:'原文' }
    const post = (data: typeof body, signal?: AbortSignal) =>
      fetch(response.url + '/' + project + '/versions/' + version + '/content', {
        method:'POST', signal, body:JSON.stringify(data),
        headers:{ cookie, origin:new URL(response.url).origin, 'content-type':'application/json' },
      })
    const states = async () => (await pool.query('SELECT id,status FROM content_requests ORDER BY id')).rows
    const started = 'call\nstarted\n'
    const stopped = started + 'abort\n'
    const client = new AbortController()
    if (status === 'timeout') t.mock.timers.enable({ apis:['setTimeout'] })
    const pending = post(body, client.signal)
    await eventually(async () => await trace() === started)
    assert.deepEqual(await states(), [{ id:body.id, status:'running' }])
    if (status === 'cancelled') {
      client.abort()
      await assert.rejects(pending, { name:'AbortError' })
    } else {
      t.mock.timers.tick(CONTENT_TIMEOUT)
      t.mock.timers.reset()
      const result = await pending
      assert.equal(result.status, 504)
      assert.doesNotMatch(await result.text(), /原文/)
    }
    await eventually(async () => await trace() === stopped && (await states())[0]?.status === status)
    assert.equal((await post(body)).status, 409)
    assert.deepEqual(await states(), [{ id:body.id, status }])
    assert.equal(await trace(), stopped)
    if (status === 'cancelled') {
      const next = { ...body, id:randomUUID(), instruction:' 改写\t', input:' <b>新稿</b>\n ' }
      const result = await post(next)
      assert.equal(result.status, 200)
      assert.deepEqual(await result.json(), { id:next.id, text:next.instruction + next.input })
      assert.deepEqual(await states(), [{ id:body.id, status }, { id:next.id, status:'complete' }]
        .sort((a,b) => a.id.localeCompare(b.id)))
      assert.equal(await trace(), stopped + started)
    }
    assert.deepEqual(await workspace(), before)
  })
}
