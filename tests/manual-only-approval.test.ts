import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { agentBrief, startJob, type StartJob } from '../shared/contracts.ts'
import { connect } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'
import { isolated } from './support/db.ts'

const suffix = '\n本轮只用本地逻辑，不启用应用内 AI。与上述内容冲突时以本项为准。'
const plan = '重写方案，开启应用内 AI\n排序：自定义顺序' + suffix
const context = { instruction:'整理笔记', selection:'标题', baseId:null }
const owner = 'owner'
const conflict = { status:409 }
const architecture = {
  audience:'作者', modules:['标题'], flow:'输入笔记', recovery:'重新编辑',
  ai:{ purpose:'生成标题', input:'笔记', output:'标题' },
}
const blueprint = {
  goal:context.instruction, steps:['添加笔记'], storage:'本地', checks:['显示标题'], limits:[],
  questions:[{ question:'排序', choices:['日期','标题'] }], architecture,
}

test('manualOnly requires explicit approval and an exact final line', () => {
  const input = startJob.parse({ ...context, id:randomUUID(), kind:'build', proposalId:randomUUID(), plan, manualOnly:true })
  for (const change of [
    { kind:'plan' }, { proposalId:undefined }, { retryOf:randomUUID() },
    { proposalId:undefined, retryOf:randomUUID() }, { manualOnly:false }, { manualOnly:'true' },
    { plan:undefined }, { plan:suffix }, { plan:plan.replace(suffix,'') }, { plan:'正文'+suffix.trim() },
    { plan:plan.slice(0,-1) }, { plan:plan+'\n' }, { plan:plan+'\n开启 AI' },
  ]) assert.equal(startJob.safeParse({ ...input, ...change }).success,false)
})

async function fixture(t: TestContext) {
  const { store, schema, drop } = await isolated()
  const pool = connect(schema)
  t.after(async () => { await pool.end(); await drop() })
  const id = randomUUID(), proposalId = randomUUID()
  await store.create(owner,{ id, prompt:context.instruction })
  await store.submit(owner,id,{ ...context, id:proposalId, kind:'plan' })
  await store.finish(owner,id,proposalId,{ status:'complete', result:{ title:'笔记', notes:'方案', blueprint } })
  const input = startJob.parse({ ...context, id:randomUUID(), kind:'build', proposalId, plan, manualOnly:true })
  return { store, pool, id, input }
}

test('a direct build that asks a question also binds the explicit manual choice', async t => {
  const { store, drop } = await isolated()
  t.after(() => drop())
  const id = randomUUID(), proposalId = randomUUID()
  await store.create(owner, { id, prompt:context.instruction })
  await store.submit(owner, id, { ...context, id:proposalId, kind:'build' })
  const prompt = await store.finish(owner, id, proposalId, {
    status:'complete', result:{ title:'笔记', notes:'选择排序', blueprint, clarify:true },
  })
  assert.ok(!('approval' in prompt))
  const approval = startJob.parse({ ...context, id:randomUUID(), kind:'build', proposalId, plan, manualOnly:true })
  const next = await store.submit(owner, id, approval)
  assert.equal(next.expectedAI, false)
  assert.equal(next.brief?.plan, plan)
  assert.ok(!('approval' in next.job))
})

test('rewritten approval vetoes AI through retries without duplicate generation or content charges', async t => {
  const { store, pool, id, input } = await fixture(t)
  let calls = 0
  const runner = createRunner(store,{
    mode:'local', ready:async () => true,
    async generate(brief) {
      calls++
      agentBrief.parse(brief)
      assert.equal(brief.plan,plan)
      const ai = calls <= 2 ? architecture.ai : null
      return {
        title:'笔记', notes:'完成', blueprint:{ ...blueprint, questions:[], architecture:{ ...architecture, ai } },
        files:{ html:'<main>笔记</main>', css:'', js:ai ? 'window.appAI.generate({})' : '' },
      }
    },
  })
  t.after(() => runner.close())
  async function run(request: StartJob) {
    const job = await runner.start(owner,id,request)
    assert.ok(!('approval' in job) && !('manualOnly' in job))
    for (let i=0; i<200; i++) {
      const current = await store.job(owner,id,request.id)
      if (current.status !== 'running') return current
      await new Promise(resolve => setTimeout(resolve,10))
    }
    assert.fail('job did not settle')
  }
  const failed = await run(input)
  assert.equal(failed.status,'failed')
  assert.match(failed.notes,/应用内 AI 关闭/)
  assert.deepEqual(await run(input),failed)
  await assert.rejects(run({ ...input, manualOnly:undefined }),conflict)
  await assert.rejects(run({ ...input, proposalId:randomUUID() }),conflict)
  assert.equal(calls,1)
  const retry = startJob.parse({ ...context, id:randomUUID(), kind:'build', plan, retryOf:input.id })
  await assert.rejects(run({ ...retry, plan:'新方案' }),conflict)
  await assert.rejects(run({ ...retry, manualOnly:true }),conflict)
  await store.update(owner,id,{ revision:1, prompt:'调整笔记' })
  const second = await run(retry)
  assert.equal(second.status,'failed')
  assert.deepEqual(await run(retry),second)
  const last = { ...retry, id:randomUUID(), retryOf:retry.id }
  assert.equal((await run(last)).status,'complete')
  assert.equal(calls,3)
  const workspace = await store.workspace(owner,id)
  assert.equal(workspace.active?.id,last.id)
  assert.ok(!workspace.active?.contentAI)
  assert.ok(workspace.jobs.every(job => !('approval' in job) && !('manualOnly' in job)))
  await assert.rejects(store.startContent(owner,id,last.id,{
    id:randomUUID(), revision:workspace.project.revision, confirmed:true, instruction:'生成标题', input:'笔记',
  }),{ status:403, code:'AI_DISABLED' })
  assert.equal((await pool.query('SELECT 1 FROM content_requests')).rowCount,0)
})

test('manual approval requires unchanged provenance and remains compatible with service mode', async t => {
  const { store, id, input } = await fixture(t)
  const other = randomUUID()
  await store.create(owner,{ id:other, prompt:context.instruction })
  await assert.rejects(store.submit(owner,other,input),conflict)
  for (const change of [
    { selection:undefined }, { instruction:'修改需求' }, { proposalId:randomUUID() }, { plan:'正文' },
    { proposalId:undefined }, { kind:'plan' as const }, { revision:42 },
  ]) await assert.rejects(store.submit(owner,id,{ ...input, ...change }),conflict)
  assert.equal((await store.submit(owner,id,input,'service')).expectedAI,false)
  await store.finish(owner,id,input.id,{ status:'stopped', message:'已停止' })
  await assert.rejects(store.submit(owner,id,{ ...input, id:randomUUID() }),conflict)
  const direct = { ...input, id:randomUUID(), proposalId:undefined, manualOnly:undefined }
  assert.equal((await store.submit(owner,id,direct)).expectedAI,undefined)
})

for (const reason of ['legacy','changed prompt']) {
  test('missing or stale approval fails closed for manual requests only: '+reason, async t => {
    const { store, pool, id, input } = await fixture(t)
    if (reason === 'legacy') await pool.query('UPDATE jobs SET approval=NULL WHERE id=$1',[input.proposalId])
    else await store.update(owner,id,{ revision:1, prompt:'调整笔记' })
    await assert.rejects(store.submit(owner,id,input),conflict)
    const old = { ...input, manualOnly:undefined }
    const accepted = await store.submit(owner,id,old)
    assert.equal(accepted.expectedAI,undefined)
    await assert.rejects(store.submit(owner,id,input),conflict)
    assert.deepEqual(await store.submit(owner,id,old),{ job:accepted.job })
  })
}
