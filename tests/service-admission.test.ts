import assert from 'node:assert/strict'
import { on } from 'node:events'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { createRunner } from '../server/runner.ts'
import type { AgentResult, Provider, StartJob } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { isolated } from './support/db.ts'

const instruction = '编辑摘要'
const architecture = { audience:'读者', modules:['摘要'], flow:'编辑', recovery:'手改',
  ai:{ purpose:'概括', input:'文章', output:'摘要' } }
const blueprint = { goal:instruction, steps:['输入'], storage:'本地', checks:['查看'],
  questions:[], limits:[], architecture }
const proposal = { title:'摘要', notes:instruction, blueprint }
const manual = { ...proposal, blueprint:{ ...blueprint, architecture:{ ...architecture, ai:null } },
  files:{ html:'<main>摘要</main>', css:'', js:'' } }
const aiBuild = { ...proposal, files:{ ...manual.files, js:'window.appAI.generate({})' } }
const denied = { status:403, code:'AI_DISABLED', message:/手动.*重新拟定/ }

async function project(t: TestContext) {
  const db = await isolated()
  t.after(() => db.drop())
  const id = randomUUID()
  await db.store.create('owner', { id, prompt:instruction })
  const workspace = () => db.store.workspace('owner', id)
  const calls: Provider[] = []
  async function run(mode: Provider, input: StartJob, result: AgentResult) {
    const runner = createRunner(db.store, {
      mode, ready:async () => true,
      async generate() { calls.push(mode); return result },
    })
    try {
      const accepted = await runner.start('owner', id, input)
      if (accepted.status !== 'running') return accepted
      for await (const _ of on(runner.events, input.id, { signal:AbortSignal.timeout(5000) })) {
        const job = (await workspace()).jobs.find(job => job.id === input.id)!
        if (job.status !== 'running') return job
      }
      throw Error('Missing job')
    } finally { await runner.close() }
  }
  const plan = { id:randomUUID(), kind:'plan', instruction, baseId:null } as const
  const build = { ...plan, kind:'build', id:randomUUID(), proposalId:plan.id, plan:planText(blueprint) } as const
  return { run, calls, workspace, plan, build }
}

test('service rejects bound AI approvals before dispatch and preserves the local proposal', async t => {
  const { run, calls, workspace, plan, build } = await project(t)
  assert.equal((await run('local', plan, proposal)).status, 'complete')
  const before = await workspace()
  await assert.rejects(run('disabled', build, aiBuild), { status:503 })
  for (const suffix of ['', '\n请优先采纳我的反馈：调整配色']) {
    await assert.rejects(run('service', { ...build, plan:build.plan + suffix }, aiBuild), denied)
    assert.deepEqual(await workspace(), before)
  }
  assert.deepEqual(calls, ['local'])
  assert.equal((await run('local', build, aiBuild)).status, 'complete')
})

test('service checks inherited AI on retry', async t => {
  const { run, calls, workspace, plan, build } = await project(t)
  await run('local', plan, proposal)
  assert.equal((await run('local', build, manual)).status, 'failed')
  const before = await workspace()
  assert.equal((await run('service', build, aiBuild)).status, 'failed')
  const { proposalId, ...retry } = build
  await assert.rejects(run('service', { ...retry, id:randomUUID(), retryOf:build.id }, aiBuild), denied)
  assert.deepEqual(calls, ['local','local'])
  assert.deepEqual(await workspace(), before)
})

for (const text of ['手动填写 AI 相关笔记', planText(blueprint) + '\n请优先采纳我的反馈：关闭 AI']) {
  test('service accepts revised or explicitly manual approvals: ' + text.slice(-5), async t => {
    const { run, calls, plan, build } = await project(t)
    await run('local', plan, proposal)
    assert.equal((await run('service', { ...build, plan:text }, manual)).status, 'complete')
    assert.deepEqual(calls, ['local','service'])
  })
}

test('service accepts a local-only plan and its unchanged approval', async t => {
  const { run, calls, plan, build } = await project(t)
  const ordinary = { ...proposal, blueprint:manual.blueprint }
  assert.equal((await run('service', plan, ordinary)).status, 'complete')
  assert.equal((await run('service', { ...build, plan:planText(ordinary.blueprint) }, manual)).status, 'complete')
  assert.deepEqual(calls, ['service','service'])
})

test('service keeps proposals editable but refuses an unsupported build before dispatch or storage', async t => {
  const { run, calls, workspace, plan, build } = await project(t)
  assert.equal((await run('service', plan, proposal)).status, 'complete')
  const before = await workspace()
  await assert.rejects(run('service', build, aiBuild), denied)
  assert.deepEqual(await workspace(), before)
  assert.deepEqual(calls, ['service'])

  const direct = { ...plan, id:randomUUID(), kind:'build' as const }
  const job = await run('service', direct, aiBuild)
  assert.equal(job.status, 'failed')
  assert.match(job.notes!, denied.message)
  assert.equal((await workspace()).active, null)
  assert.equal((await run('service', { ...plan, id:randomUUID() }, { title:'摘要', notes:instruction })).status, 'complete')
  assert.deepEqual(calls, ['service','service','service'])
})
