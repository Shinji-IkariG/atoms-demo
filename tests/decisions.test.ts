import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { connect, openStore } from '../server/database.ts'
import { provider } from '../server/provider.ts'
import type { AgentResult, StartJob } from '../shared/contracts.ts'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import { isolated } from './support/db.ts'

const plan = { title: '清单', notes: '添加任务' }
const files = { html: '<main>清单</main>', js: '', css: '' }
const blueprint = { goal: '管理任务', steps: ['添加'], storage: '本地', checks: ['显示任务'], limits: [], questions: [] }
const build = { ...plan, files, blueprint }
const proposal = { ...plan, blueprint: { ...blueprint, questions: [{ question: '如何排序？', choices: ['日期', '名称'] }] } }
const clarify = { ...proposal, clarify: true as const }

function input(baseId: string | null = null): StartJob {
  return { id: randomUUID(), kind: 'build', instruction: '修改清单', baseId }
}

async function fixture(t: TestContext) {
  const db = await isolated()
  t.after(() => db.drop())
  const owner = randomUUID(), id = randomUUID()
  await db.store.create(owner, { id, prompt: '清单' })
  const submit = (job: StartJob) => db.store.submit(owner, id, job)
  const complete = (job: StartJob, result: AgentResult) =>
    db.store.finish(owner, id, job.id, { status: 'complete', result })
  return { ...db, owner, id, submit, complete }
}

test('current protocol accepts explicit clarification only before confirmation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'd-'))
  const path = join(dir, 's')
  let result: AgentResult = clarify
  const server = createServer((req, res) => {
    req.resume()
    res.writeHead(200, { 'x-atoms-protocol': BRIDGE_PROTOCOL }).end(JSON.stringify({ type: 'result', result }) + '\n')
  })
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await once(server, 'close')
    await rm(dir, { recursive: true, force: true })
  })
  server.listen(path)
  await once(server, 'listening')
  const client = provider('local', path)
  const generate = (plan?: string) => client.generate({
    kind: 'build', instruction: '修改', current: files, original: '清单', plan,
  }, AbortSignal.timeout(3000), async () => {})
  assert.deepEqual(await generate(), clarify)
  await assert.rejects(generate('按日期'), /已确认/)
  result = proposal
  await assert.rejects(generate())
  result = build
  await assert.rejects(generate('按日期'), /完全相同/)
  result = { ...build, files:{ ...files, html:'<main>按日期排列的清单</main>' } }
  assert.deepEqual(await generate('按日期'), result)
})

test('plans and paused builds preserve the active version and data through replay and confirmation', async t => {
  const { owner, id, store, submit, complete } = await fixture(t)
  const first = input()
  await submit(first)
  await complete(first, build)
  const data = await store.save(owner, id, { versionId: first.id, revision: 0, values: { item: 'private-item' } })
  const before = await store.workspace(owner, id)
  for (const kind of ['plan', 'build'] as const) {
    const job = { ...input(first.id), kind }
    await submit(job)
    const done = await complete(job, kind === 'plan' ? proposal : clarify)
    assert.equal(done.status, 'complete')
    assert.deepEqual(done.blueprint, proposal.blueprint)
    assert.deepEqual(await submit(job), { job: done })
    assert.deepEqual(await complete(job, build), done)
    assert.deepEqual(await store.job(owner, id, job.id), done)
    await assert.rejects(store.job('other', id, job.id))
    assert.equal((await store.list(owner))[0]?.latestNeedsInput, true)
    const after = await store.workspace(owner, id)
    assert.deepEqual(after.jobs.at(-1), done)
    assert.deepEqual(after.active, before.active)
    assert.deepEqual(after.versions, before.versions)
    assert.equal(after.project.revision, before.project.revision)
    assert.deepEqual(after.data, data)
  }
  const confirmed = { ...input(first.id), plan: '按日期' }
  const { brief } = await submit(confirmed)
  assert.deepEqual(brief?.previousBlueprint, blueprint)
  assert.doesNotMatch(JSON.stringify(brief), /private-item|如何排序/)
  await assert.rejects(complete(confirmed, clarify))
  assert.equal((await store.job(owner, id, confirmed.id)).status, 'running')
  await complete(confirmed, { ...build, blueprint: { ...blueprint, goal: '排序' } })
  assert.ok(!(await store.list(owner))[0]?.latestNeedsInput)
  await store.restore(owner, id, first.id, confirmed.id)
  const late = input(first.id)
  assert.deepEqual((await submit(late)).brief?.previousBlueprint, blueprint)
  await store.finish(owner, id, late.id, { status: 'stopped', message: '停止' })
  assert.equal((await complete(late, clarify)).blueprint, null)
})

test('latest questions apply only to their active base, including the initial empty project', async t => {
  const { owner, id, store, submit, complete } = await fixture(t)
  const needsInput = async () => (await store.list(owner))[0]!.latestNeedsInput ?? false
  const initial = input()
  await submit(initial)
  await complete(initial, clarify)
  assert.equal(await needsInput(), true)

  const v1 = { ...input(), plan: '按日期' }
  await submit(v1)
  await complete(v1, build)
  assert.equal(await needsInput(), false)
  const v2 = input(v1.id)
  await submit(v2)
  await complete(v2, build)
  const question = input(v2.id)
  await submit(question)
  await complete(question, clarify)
  assert.equal(await needsInput(), true)

  await store.restore(owner, id, v1.id, v2.id)
  assert.equal(await needsInput(), false)
  await store.restore(owner, id, v2.id, v1.id)
  assert.equal(await needsInput(), true)
})

test('copies and manual edits have no generated decision context', async t => {
  const { owner, id, store, submit, complete } = await fixture(t)
  const first = input()
  await submit(first)
  await complete(first, build)
  const { project } = await store.workspace(owner, id)
  const copy = await store.fork(owner, id, first.id, {
    id: randomUUID(), revision: project.revision, title: '副本', dataRevision: null,
  })
  const next = input(copy.project.activeId)
  assert.equal((await store.submit(owner, copy.project.id, next)).brief?.previousBlueprint, null)
  const edit = randomUUID()
  await store.edit(owner, id, { id: edit, baseId: first.id, files: { ...files, html: '修改' } })
  assert.equal((await submit(input(edit))).brief?.previousBlueprint, null)
})

test('incremental migration preserves legacy builds and plans across repeated opens', async t => {
  const { schema, owner, id, submit, complete } = await fixture(t)
  const first = input()
  await submit(first)
  await complete(first, { ...plan, files })
  const pool = connect(schema)
  try { await pool.query('ALTER TABLE jobs DROP COLUMN blueprint') } finally { await pool.end() }
  for (const result of [plan, proposal]) {
    const store = await openStore(schema)
    try {
      assert.equal((await store.job(owner, id, first.id)).blueprint, null)
      const job = { ...input(first.id), kind: 'plan' as const }
      const { brief } = await store.submit(owner, id, job)
      assert.deepEqual(brief?.current, files)
      assert.equal(brief?.previousBlueprint, null)
      const done = await store.finish(owner, id, job.id, { status: 'complete', result })
      assert.deepEqual(done.blueprint, result === plan ? null : proposal.blueprint)
    } finally { await store.close() }
  }
})
