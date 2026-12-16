import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { startJob, type StartJob } from '../shared/contracts.ts'
import { isProposal, planText } from '../shared/intent.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'
import { createRunner } from '../server/runner.ts'
import { isolated } from './support/db.ts'

const instruction = '整理卡片'
const ai = { purpose:'起草摘要', input:'卡片正文', output:'摘要草稿' }
async function fixture(t: TestContext, mode: 'local' | 'service' = 'local') {
  const { store, drop } = await isolated()
  const owner = 'owner'
  let id: string = randomUUID()
  await store.create(owner, { id, prompt:instruction })
  let output: 'legacy' | 'manual' | 'ai' = 'legacy'
  const runner = createRunner(store, {
    mode, ready:async () => true,
    async generate() {
      const enabled = output === 'ai'
      return {
        title:'已生成卡片', notes:'新版已生成',
        files:{ html:'<main>卡片</main>', css:'', js:enabled ? 'window.appAI.generate({})' : '' },
        blueprint:output === 'legacy' ? undefined : {
          goal:instruction, steps:['填写正文'], storage:'本地', checks:['显示正文'], limits:[], questions:[],
          architecture:{ audience:'作者', modules:['卡片'], flow:'编辑正文', recovery:'重试', ai:enabled ? ai : null },
        },
      }
    },
  })
  t.after(async () => { await runner.close(); await drop() })
  const workspace = () => store.workspace(owner,id)
  async function run(result: typeof output, options: Partial<StartJob> = {}) {
    output = result
    const request = startJob.parse({
      id:randomUUID(), kind:'build', baseId:(await workspace()).active?.id ?? null, instruction, ...options,
    })
    await runner.start(owner,id,request)
    for (let i=0; i<200; i++) {
      const job = await store.job(owner,id,request.id)
      if (job.status !== 'running') return job
      await new Promise(resolve => setTimeout(resolve,10))
    }
    assert.fail('job did not settle')
  }
  async function propose() {
    const before = await workspace()
    const job = await run('ai')
    assert.ok(isProposal(job), job.notes)
    assert.doesNotMatch(job.notes,/已生成/)
    assert.match(job.notes,/上版.*勾选.*手工.*每次.*确认/)
    assert.deepEqual((await workspace()).versions,before.versions)
    assert.equal((await workspace()).active?.id,before.active?.id)
    const proposal = job.blueprint!
    assert.deepEqual(proposal.architecture?.ai,ai)
    assert.equal(proposal.questions.length,1)
    const question = proposal.questions[0]!
    assert.match(question.question,/人工核对/)
    const plan = planText(proposal) + '\n' + question.question + '：' + question.choices[0]
    return { proposalId:job.id, plan }
  }
  async function fork() {
    const { active, project } = await workspace()
    assert.ok(active)
    const copy = await store.fork(owner,id,active.id,{
      id:randomUUID(), title:'卡片副本', revision:project.revision, dataRevision:null,
    })
    id = copy.project.id
  }
  return { run, workspace, propose, fork }
}

test('legacy edits stay runnable and only a bound approval upgrades a manual version', async t => {
  const { run, workspace, propose } = await fixture(t)
  await run('legacy')
  const base = await run('legacy')
  assert.equal((await workspace()).active?.id,base.id)
  const approval = await propose()
  const fake = await run('ai',{ plan:approval.plan })
  assert.equal(fake.status,'failed')
  assert.equal((await run('ai',{ plan:approval.plan, retryOf:fake.id })).status,'failed')
  assert.equal((await workspace()).active?.id,base.id)
  const approved = await run('ai',await propose())
  assert.equal((await workspace()).active?.id,approved.id)
  assert.equal((await workspace()).active?.contentAI,true)
  const edit = await run('ai')
  assert.equal((await workspace()).active?.id,edit.id)
})

test('manual veto survives retries and a later direct upgrade needs fresh approval', async t => {
  const { run, workspace, propose } = await fixture(t)
  const base = await run('manual')
  const approval = await propose()
  const plan = approval.plan + '\n' + manualOnlyNote
  const denied = await run('ai',{ ...approval, plan, manualOnly:true })
  assert.equal(denied.status,'failed')
  const retry = await run('ai',{ plan, retryOf:denied.id })
  assert.equal(retry.status,'failed')
  assert.equal((await workspace()).active?.id,base.id)
  const manual = await run('manual',{ plan, retryOf:retry.id })
  assert.equal((await workspace()).active?.id,manual.id)
  await propose()
  const veto = await run('ai',{ instruction:'不要AI' })
  assert.equal(veto.status,'failed')
  assert.match(veto.notes,/关闭应用内 AI/)
  assert.equal((await workspace()).active?.id,manual.id)
})

test('explicit vetoes on a manual base reject AI output without creating a version', async t => {
  const { run, workspace } = await fixture(t)
  const base = await run('manual')
  const before = await workspace()
  assert.equal(before.active?.id,base.id)
  for (const instruction of ['不要 AI', '不需要应用内 AI', 'No AI', 'I do not need in-app AI']) {
    const job = await run('ai',{ instruction })
    assert.equal(job.status,'failed',instruction)
    assert.match(job.notes,/关闭应用内 AI/)
    const after = await workspace()
    assert.equal(after.active?.id,base.id)
    assert.deepEqual(after.versions,before.versions)
  }
})

test('a direct veto on an AI version survives a retry and leaves the original available', async t => {
  const { run, workspace } = await fixture(t)
  const base = await run('ai')
  const before = await workspace()
  assert.equal(before.active?.contentAI,true)
  const instruction = '关闭应用内 AI'
  const rejected = await run('ai',{ instruction })
  assert.equal(rejected.status,'failed')
  assert.match(rejected.notes,/关闭应用内 AI/)
  const retry = await run('ai',{ instruction, retryOf:rejected.id })
  assert.equal(retry.status,'failed')
  assert.equal((await workspace()).active?.id,base.id)
  assert.deepEqual((await workspace()).versions,before.versions)
  // Editing a label does not revoke the current version's capability.
  const label = await run('ai',{ instruction:'把按钮文字改成“关闭应用内 AI”' })
  assert.equal((await workspace()).active?.id,label.id)
  const changed = await run('manual',{ instruction })
  const after = await workspace()
  assert.equal(after.active?.id,changed.id)
  assert.equal(!!after.active?.contentAI,false)
})

test('first local build may use AI', async t => {
  const { run, workspace } = await fixture(t)
  await run('ai')
  assert.equal((await workspace()).active?.contentAI,true)
})

test('service rejects an incompatible upgrade before offering approval', async t => {
  const { run, workspace } = await fixture(t,'service')
  const base = await run('manual')
  const job = await run('ai')
  assert.equal(job.status,'failed')
  assert.match(job.notes,/服务模式/)
  assert.equal((await workspace()).active?.id,base.id)
})

test('a manual copy without a blueprint still requires approval', async t => {
  const { run, fork, propose } = await fixture(t)
  await run('manual')
  await fork()
  await propose()
})
