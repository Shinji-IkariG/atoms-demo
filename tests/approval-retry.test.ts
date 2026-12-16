import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { agentBrief, startJob } from '../shared/contracts.ts'
import { isolated } from './support/db.ts'

const instruction = '制作计数器'
const conflict = { status: 409, code: 'CONFLICT' }

test('retryOf is an optional UUID exclusive with proposalId', () => {
  const request = { id: randomUUID(), instruction, baseId: null, kind: 'build' }
  assert.ok(startJob.safeParse(request).success)
  assert.equal(startJob.safeParse({ ...request, retryOf: 'invalid' }).success, false)
  assert.equal(startJob.safeParse({ ...request, retryOf: randomUUID(), proposalId: randomUUID() }).success, false)
})

for (const kind of ['build', 'plan'] as const) {
  for (const status of ['failed', 'stopped'] as const) {
    test(`${status} ${kind} retries require the exact latest job and remain replayable after replanning`, async t => {
      const { store, drop } = await isolated()
      t.after(() => drop())
      const id = randomUUID()
      await store.create('owner', { id, prompt: instruction })
      const first = startJob.parse({
        id: randomUUID(), instruction, baseId: null, kind, selection: '按钮',
        plan: kind === 'build' ? '每次加一' : undefined,
      })
      await store.submit('owner', id, first)
      await store.finish('owner', id, first.id, { status, message: '未完成' })
      const retry = startJob.parse({ ...first, id: randomUUID(), retryOf: first.id })
      for (const change of [
        { retryOf: randomUUID() }, { instruction: '改需求' }, { plan: '改计划' },
        { selection: undefined }, { baseId: randomUUID() }, { kind: kind === 'plan' ? 'build' : 'plan' },
      ]) {
        await assert.rejects(store.submit('owner', id, startJob.parse({ ...retry, ...change })), conflict)
      }
      const accepted = await store.submit('owner', id, retry)
      assert.ok(accepted.brief && !('retryOf' in accepted.brief))
      assert.equal(agentBrief.safeParse({ ...accepted.brief, retryOf: first.id }).success, false)
      assert.deepEqual(await store.submit('owner', id, retry), { job: accepted.job })
      await store.finish('owner', id, retry.id, { status, message: '未完成' })
      const stale = { ...retry, id: randomUUID() }
      await assert.rejects(store.submit('owner', id, stale), conflict)

      const replan = startJob.parse({ ...first, id: randomUUID(), kind: 'plan', plan: undefined })
      await store.submit('owner', id, replan)
      await store.finish('owner', id, replan.id, { status: 'complete', result: { title: '计数器', notes: '新计划' } })
      await assert.rejects(store.submit('owner', id, { ...stale, retryOf: retry.id }), conflict)
      await assert.rejects(store.submit('owner', id, { ...replan, id: randomUUID(), retryOf: replan.id }), conflict)
      const replay = await store.submit('owner', id, retry)
      assert.equal(replay.brief, undefined)
      assert.equal(replay.job.status, status)
      const workspace = await store.workspace('owner', id)
      assert.equal(workspace.project.activeId, null)
      assert.deepEqual(workspace.jobs.map(job => job.id), [first.id, retry.id, replan.id])
    })
  }
}
