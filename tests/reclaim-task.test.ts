import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { connect, openStore } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'
import type { AgentBrief } from '../shared/contracts.ts'
import { isolated } from './support/db.ts'

// Exit inside the mock provider, bypassing both runner.close and the failure handler.
const interruptedWorker = `
  import { openStore } from './server/database.ts'
  import { createRunner } from './server/runner.ts'
  const { schema, key, input } = JSON.parse(process.argv[1])
  const store = await openStore(schema)
  const runner = createRunner(store, {
    mode: 'service', ready: async () => true,
    async generate(_, signal, started) {
      await started()
      if (await store.heartbeat(input.id)) process.exit(17)
      throw Error('missing lease')
    }
  })
  await runner.start(...key, input)
`

test('生成进程退出后两个 runner 只回收一次，手动重试只生成一个版本', { timeout: 20000 }, async t => {
  const db = await isolated()
  const pool = connect(db.schema)
  let cleanup = async () => {}
  t.after(async () => {
    await cleanup()
    await pool.end()
    await db.drop()
  })
  const key = [randomUUID(), randomUUID()] as const
  const first = { id: randomUUID(), kind: 'build' as const, baseId: null, instruction: '制作计数器' }
  const result = { title: '计数器', notes: '完成', files: { html: '<output>0</output>', css: '', js: '' } }
  await db.store.create(key[0], { id: key[1], prompt: first.instruction })
  await db.store.submit(...key, first)
  await db.store.finish(...key, first.id, { status: 'complete', result })
  const input = { ...first, id: randomUUID(), baseId: first.id, instruction: '调整初始值' }
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', interruptedWorker,
    JSON.stringify({ schema: db.schema, key, input })], { timeout: 10000 })
  assert.equal(child.status, 17, child.error?.message ?? 'worker did not exit after heartbeat')

  const peer = await openStore(db.schema)
  const stores = [db.store, peer]
  const calls: AgentBrief[] = []
  const gate = Promise.withResolvers<void>()
  const files = { ...result.files, html: '<output>1</output>' }
  const runners = stores.map(store => createRunner(store, {
    mode: 'service', ready: async () => true,
    async generate(brief, _signal, started) {
      calls.push(brief)
      await started()
      await gate.promise
      return { ...result, files }
    },
  }))
  cleanup = async () => {
    gate.resolve()
    await Promise.all(runners.map(runner => runner.close()))
    await peer.close()
  }
  const cutoff = Date.now() - 20000
  await pool.query('UPDATE jobs SET created_at=$2, heartbeat_at=$3 WHERE id=$1', [input.id, cutoff - 60000, cutoff])
  const recover = () => Promise.all(stores.map(store => store.recover(cutoff)))
  const before = await peer.workspace(...key)
  assert.deepEqual(await recover(), [0, 0])
  const replay = () => Promise.all(runners.map(runner => runner.start(...key, input)))
  assert.deepEqual((await replay()).map(job => job.status), ['running', 'running'])
  await pool.query('UPDATE jobs SET heartbeat_at=$2 WHERE id=$1', [input.id, cutoff - 1])
  assert.deepEqual((await recover()).sort(), [0, 1])
  const failed = await peer.job(...key, input.id)
  assert.equal(failed.status, 'failed')
  assert.match(failed.notes ?? '', /中断/)
  assert.deepEqual(failed.events.map(event => event.stage), ['accepted', 'generating', 'failed'])
  assert.deepEqual(await replay(), [failed, failed])
  assert.equal(calls.length, 0)
  assert.equal((await peer.list(key[0]))[0]?.latestStatus, 'failed')
  assert.deepEqual(await peer.workspace(...key), { ...before, jobs: [before.jobs[0], failed] })

  const retry = { ...input, id: randomUUID(), retryOf: input.id }
  const startRetry = () => Promise.all(runners.map(runner => runner.start(...key, retry)))
  assert.deepEqual((await startRetry()).map(job => job.id), [retry.id, retry.id])
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0]?.current, result.files)
  await assert.rejects(runners[0]!.start(...key, { ...retry, id: randomUUID() }), { status: 409 })
  // Progress and completion share an event name. Only a terminal row proves the write committed.
  const finished = Promise.withResolvers<void>()
  for (const runner of runners) {
    runner.events.on(retry.id, () => {
      peer.job(...key, retry.id).then(job => {
        if (job.status !== 'running') finished.resolve()
      }, finished.reject)
    })
  }
  gate.resolve()
  await finished.promise
  const done = await peer.job(...key, retry.id)
  assert.equal(done.status, 'complete')
  assert.deepEqual(await startRetry(), [done, done])
  assert.equal(calls.length, 1)
  const after = await db.store.workspace(...key)
  assert.deepEqual(after.jobs, [before.jobs[0], failed, done])
  assert.deepEqual(after.versions.map(version => version.id), [retry.id, first.id])
  assert.deepEqual(after.active?.files, files)
  assert.deepEqual(await peer.version(...key, first.id), before.active)
})
