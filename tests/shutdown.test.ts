import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Job, StartJob } from '../shared/contracts.ts'
import type { Store } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'

const input: StartJob = { id: 'job', kind: 'build', baseId: null, instruction: '计数器' }
const job: Job = {
  ...input, plan: null, selection: null, status: 'running', events: [], notes: '', createdAt: 0,
}
const brief = {
  kind: 'build' as const, original: input.instruction, instruction: input.instruction,
  current: null, previousScenario: null,
}

function fixture() {
  const submit = Promise.withResolvers<Awaited<ReturnType<Store['submit']>>>()
  const finishing = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<Job>()
  const calls: Parameters<Store['finish']>[] = []
  const signals: AbortSignal[] = []
  let submissions = 0
  const store = {
    async submit() {
      submissions++
      return submit.promise
    },
    async finish(...args) {
      calls.push(args)
      finishing.resolve()
      return finish.promise
    },
    async progress() { return true },
    async heartbeat() { return true },
  } satisfies Parameters<typeof createRunner>[0]
  const runner = createRunner(store, {
    mode: 'service', ready: async () => true,
    async generate(_, signal) {
      signals.push(signal)
      return new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
  })
  const start = () => runner.start('owner', 'project', input)
  return { runner, start, submit, finishing, finish, calls, signals, submissions: () => submissions }
}

test('shutdown during checking never begins a new completion transaction', async () => {
  const waiting = Promise.withResolvers<void>()
  const checked = Promise.withResolvers<boolean>()
  const writes: string[] = []
  const runner = createRunner({
    submit: async () => ({ job,brief }),
    heartbeat: async () => true,
    async progress(_,stage) {
      assert.equal(stage,'checking')
      waiting.resolve()
      return checked.promise
    },
    async finish(_owner, _id, _jobId, outcome) {
      writes.push(outcome.status)
      return { ...job, status:outcome.status }
    },
  }, {
    mode:'service',ready:async()=>true,
    generate:async()=>({ title:'计数器',notes:'本地计算',files:{html:'<p>0</p>',css:'',js:''} }),
  })
  await runner.start('owner','project',input)
  await waiting.promise
  const closing = runner.close()
  checked.resolve(true)
  await closing
  assert.deepEqual(writes,['failed'])
})

test('close rejects new starts and waits for a late insert and its terminal write', async () => {
  const f = fixture()
  const started = f.start()
  const closing = f.runner.close()
  assert.equal(f.runner.close(), closing)
  let closed = false
  void closing.then(() => { closed = true })
  await assert.rejects(f.start(), { status: 503, code: 'UNAVAILABLE' })
  assert.equal(f.submissions(), 1)
  assert.equal(closed, false)
  f.submit.resolve({ job, brief })
  await f.finishing.promise
  assert.equal(closed, false)
  assert.equal(f.signals.length, 0)
  assert.deepEqual(f.calls, [['owner', 'project', job.id, { status: 'failed', message: '生成已中断，可以重新发送。' }]])
  const terminal = { ...job, status: 'failed' as const }
  f.finish.resolve(terminal)
  assert.equal(await started, terminal)
  await closing
  await assert.rejects(f.start(), { status: 503 })
})

test('shutdown leaves replayed jobs alone', async () => {
  const f = fixture()
  const started = f.start()
  const closing = f.runner.close()
  f.submit.resolve({ job })
  assert.equal(await started, job)
  await closing
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.signals, [])
})

test('submit failure reaches the caller and releases close', async () => {
  const f = fixture()
  const started = f.start()
  const closing = f.runner.close()
  f.submit.reject(Error('submit failed'))
  await assert.rejects(started, /submit failed/)
  await closing
  assert.deepEqual(f.calls, [])
})

test('close aborts an active generator and drains its failure write once', async () => {
  const f = fixture()
  f.submit.resolve({ job, brief })
  await f.start()
  const closing = f.runner.close()
  assert.equal(f.signals[0]?.aborted, true)
  let closed = false
  void closing.then(() => { closed = true })
  await f.finishing.promise
  assert.equal(closed, false)
  f.finish.resolve({ ...job, status: 'failed' })
  await closing
  await f.runner.close()
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0]?.[3].status, 'failed')
})
