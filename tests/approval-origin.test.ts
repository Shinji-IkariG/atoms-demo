import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { agentBrief, startJob } from '../shared/contracts.ts'
import { isolated } from './support/db.ts'

const instruction = '制作计数器'
const result = { title: '计数器', notes: '点击增加计数' }
const stale = { status: 409, code: 'CONFLICT', message: /重新打开项目核对最新方案/ }

test('another tab replaces a proposal on the same base, but accepted jobs remain replayable', async t => {
  const { store, drop } = await isolated()
  t.after(() => drop())
  const id = randomUUID()
  await store.create('owner', { id, prompt: instruction })
  const first = startJob.parse({ id: randomUUID(), instruction, baseId: null, kind: 'plan' })
  await store.submit('owner', id, first)
  await store.finish('owner', id, first.id, { status: 'complete', result })

  const revise = startJob.parse({ ...first, id: randomUUID(), proposalId: first.id })
  const { brief } = await store.submit('owner', id, revise)
  assert.ok(brief && !('proposalId' in brief))
  await store.finish('owner', id, revise.id, { status: 'complete', result })
  const approve = startJob.parse({ ...revise, id: randomUUID(), kind: 'build', plan: result.notes })
  await assert.rejects(store.submit('owner', id, approve), stale)
  await assert.rejects(store.submit('owner', id, { ...revise, id: randomUUID() }), stale)
  assert.equal((await store.workspace('owner', id)).jobs.length, 2)

  const latest = { ...approve, proposalId: revise.id }
  await assert.rejects(store.submit('owner', id, { ...latest, plan: undefined }), { status: 409 })
  await assert.rejects(store.submit('owner', id, { ...latest, kind: 'plan' }), { status: 409 })
  const accepted = await store.submit('owner', id, latest)
  assert.ok(accepted.brief && !('proposalId' in accepted.brief))
  assert.equal(accepted.brief.plan, result.notes)
  assert.equal(agentBrief.safeParse({ ...accepted.brief, proposalId: revise.id }).success, false)
  assert.deepEqual(await store.submit('owner', id, latest), { job: accepted.job })
  const replay = await store.submit('owner', id, revise)
  assert.equal(replay.brief, undefined)
  assert.equal(replay.job.status, 'complete')
  assert.equal((await store.workspace('owner', id)).jobs.length, 3)
})

test('only a completed clarification in the same project can authorize a follow-up build', async t => {
  const { store, drop } = await isolated()
  t.after(() => drop())
  const id = randomUUID(), other = randomUUID()
  for (const project of [id, other]) await store.create('owner', { id: project, prompt: instruction })
  const build = startJob.parse({ id: randomUUID(), instruction, baseId: null, kind: 'build' })
  await store.submit('owner', id, build)
  const approval = { ...build, id: randomUUID(), proposalId: build.id, plan: '步长为一' }
  await assert.rejects(store.submit('owner', id, approval), stale)
  await store.finish('owner', id, build.id, { status: 'complete', result: {
    ...result, clarify: true, blueprint: {
      goal: instruction, steps: [result.notes], storage: '本地', checks: ['数字增加'], limits: [],
      questions: [{ question: '步长？', choices: ['一', '二'] }],
    },
  } })
  await assert.rejects(store.submit('owner', other, approval), stale)
  assert.ok((await store.submit('owner', id, approval)).brief)
  await store.finish('owner', id, approval.id, { status: 'failed', message: '失败' })
  await assert.rejects(store.submit('owner', id, { ...approval, id: randomUUID(), proposalId: approval.id }), stale)
})
