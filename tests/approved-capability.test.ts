import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { agentBrief, type StartJob } from '../shared/contracts.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import { connect, openStore } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'
import { isolated } from './support/db.ts'

const legacy = { goal:'编辑文章', steps:['输入文章'], storage:'本地', checks:['显示摘要'], limits:[], questions:[] }
function design(ai: boolean): Blueprint {
  return { ...legacy, architecture: {
    audience:'读者', modules:['摘要'], flow:'输入文章', recovery:'手改',
    ai: ai ? { purpose:'概括', input:'文章', output:'摘要' } : null,
  } }
}
function build(ai: boolean) {
  return { title:'文章', notes:'完成', blueprint:design(ai), files: {
    html:'<main>固定模板</main>', css:'', js:ai ? 'window.appAI.generate({})' : '',
  } }
}

async function fixture(t: TestContext, proposal: Blueprint) {
  const { store, drop, schema } = await isolated()
  const pool = connect(schema)
  t.after(async () => { await pool.end(); await drop() })
  const owner = 'owner', id = randomUUID(), instruction = '编辑文章'
  await store.create(owner,{ id, prompt:instruction })
  const baseId = randomUUID()
  await store.submit(owner,id,{ id:baseId, kind:'build', instruction, baseId:null })
  await store.finish(owner,id,baseId,{ status:'complete', result:build(false) })
  const proposalId = randomUUID()
  const context = { instruction, baseId, selection:'正文' }
  await store.submit(owner,id,{ ...context, id:proposalId, kind:'plan' })
  await store.finish(owner,id,proposalId,{ status:'complete', result:{ title:'文章', notes:'方案', blueprint:proposal } })
  const input: StartJob = { ...context, id:randomUUID(), proposalId, kind:'build', plan:planText(proposal) }
  let calls = 0
  // Recreate the worker and its connection pool for every submission, including replays.
  async function run(request: StartJob, ai: boolean) {
    const worker = await openStore(schema)
    const runner = createRunner(worker, {
      mode:'service', ready:async () => true,
      async generate(brief) {
        calls++
        agentBrief.parse(brief)
        return build(ai)
      },
    })
    try {
      const accepted = await runner.start(owner,id,request)
      assert.ok(!('approval' in accepted))
      for (let attempt = 0; attempt < 200; attempt++) {
        const job = await store.job(owner,id,request.id)
        assert.ok(!('approval' in job))
        if (job.status !== 'running') return job
        await new Promise(resolve => setTimeout(resolve,10))
      }
      assert.fail('job did not settle')
    } finally {
      await runner.close()
      await worker.close()
    }
  }
  async function changePrompt() {
    const { project } = await store.workspace(owner,id)
    await store.update(owner,id,{ revision:project.revision, prompt:'改为手工处理' })
  }
  return { pool, input, run, changePrompt, calls:() => calls, workspace:() => store.workspace(owner,id) }
}

for (const ai of [true,false]) {
  test('approved AI=' + ai + ' rejects drift, preserves the active version and binds retries', async t => {
    const { pool, input, run, calls, workspace } = await fixture(t,design(ai))
    const failed = await run(input,!ai)
    assert.equal(failed.status,'failed')
    assert.match(failed.notes,/已批准.*应用内 AI/)
    assert.deepEqual(await run(input,ai),failed)
    assert.equal(calls(),1)
    const digest = createHash('sha256').update(input.instruction).digest('hex')
    const rows = await pool.query('SELECT approval FROM jobs ORDER BY seq')
    assert.deepEqual(rows.rows.map(row => row.approval), [null, { digest }, { digest, expectedAI:ai }])
    const retry = { ...input, id:randomUUID(), proposalId:undefined, retryOf:input.id }
    assert.equal((await run(retry,!ai)).status,'failed')
    const before = await workspace()
    assert.ok(before.jobs.every(job => !('approval' in job)))
    assert.equal(before.active?.id,input.baseId)
    assert.equal(before.versions.length,1)
    const next = { ...retry, id:randomUUID(), retryOf:retry.id }
    assert.equal((await run(next,ai)).status,'complete')
    const after = await workspace()
    assert.equal(after.active?.id,next.id)
    assert.equal(!!after.active?.contentAI,ai)
  })
}

for (const [name, change] of Object.entries({
  edited:{ plan:'改成本地模板' }, instruction:{ instruction:'改需求' }, selection:{ selection:'标题' },
  direct:{ proposalId:undefined }, legacy:{}, questions:{},
})) {
  test(name + ' leaves the capability decision open', async t => {
    const proposal = name === 'legacy' ? legacy : design(true)
    if (name === 'questions') proposal.questions = [{ question:'方式', choices:['自动','手动'] }]
    const { input, run } = await fixture(t,proposal)
    assert.equal((await run({ ...input, ...change },false)).status,'complete')
  })
}

test('changing the project prompt releases the original approval', async t => {
  const { input, run, changePrompt } = await fixture(t,design(true))
  await changePrompt()
  assert.equal((await run(input,false)).status,'complete')
})

test('explicit feedback releases approval', async t => {
  const { input, run } = await fixture(t,design(true))
  assert.equal((await run({ ...input, plan:input.plan + '\n反馈：改为手动' },false)).status,'complete')
})

test('a prompt change after failure releases approval on retry', async t => {
  const { input, run, changePrompt } = await fixture(t,design(true))
  assert.equal((await run(input,false)).status,'failed')
  await changePrompt()
  assert.equal((await run({ ...input, id:randomUUID(), proposalId:undefined, retryOf:input.id },false)).status,'complete')
})

test('upgrade with existing rows and subsequent legacy writes never infers approval', async t => {
  const { pool, input, run } = await fixture(t,design(true))
  // Simulate a pre-upgrade schema in this disposable test namespace.
  await pool.query('ALTER TABLE jobs RENAME COLUMN approval TO unused_approval')
  assert.equal((await run(input,false)).status,'complete')
  const legacyId = randomUUID()
  await pool.query(`INSERT INTO jobs(id, project_id, kind, base_id, instruction, selection, plan, status, events, created_at)
    SELECT $1, project_id, kind, id, instruction, selection, plan, 'failed', events, created_at FROM jobs WHERE id=$2`,
  [legacyId,input.id])
  const retry = { ...input, baseId:input.id, id:randomUUID(), proposalId:undefined, retryOf:legacyId }
  assert.equal((await run(retry,false)).status,'complete')
  assert.ok((await pool.query('SELECT approval FROM jobs')).rows.every(row => row.approval === null))
})

test('retry never searches past an identical failed job with no provenance', async t => {
  const { input, run, pool } = await fixture(t,design(true))
  assert.equal((await run(input,false)).status,'failed')
  const latest = randomUUID()
  await pool.query(`INSERT INTO jobs(id, project_id, kind, base_id, instruction, selection, plan, status, events, created_at)
    SELECT $1, project_id, kind, base_id, instruction, selection, plan, status, events, created_at FROM jobs WHERE id=$2`,
  [latest,input.id])
  const retry = { ...input, id:randomUUID(), proposalId:undefined, retryOf:input.id }
  await assert.rejects(run(retry,false),/任务已变化/)
  assert.equal((await run({ ...retry, retryOf:latest },false)).status,'complete')
})
