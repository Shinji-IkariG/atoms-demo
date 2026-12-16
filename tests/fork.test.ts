import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { forkProject, type ForkProject, type Workspace } from '../shared/contracts.ts'
import { MAX_TITLE } from '../shared/limits.ts'
import { setup } from './support/db.ts'

const scenario = {
  name: '计数',
  steps: [{ action: 'click' as const, selector: 'button', value: '' },
    { action: 'contains' as const, selector: 'output', value: '1' }],
}
const files = { html: '<button>+</button><output>0</output>', css: '', js: '' }

async function fixture(t: TestContext) {
  const { request, response, store } = await setup(t)
  const token = response.headers.get('set-cookie')!.split(';')[0]!.split('=')[1]!
  const owner = createHash('sha256').update(token).digest('hex')
  const id = randomUUID(), first = randomUUID(), second = randomUUID()
  await store.create(owner, { id, prompt: '初始需求' })
  for (const jobId of [first, second]) {
    const old = jobId === first
    await store.submit(owner, id, { id: jobId, kind: 'build', instruction: '生成', baseId: old ? null : first })
    await store.finish(owner, id, jobId, { status: 'complete', result: {
      title: '计数器', notes: '生成完成', files: old ? files : { ...files, html: '新版' }, scenario: old ? scenario : null,
    } })
  }
  const observed = { result: 'ok' as const, overflow: false, wrote: false, step: 2 }
  await store.verify(owner, id, first, {
    runId: randomUUID(), previousRunId: null, checker: 1, desktop: observed, mobile: observed, previous: null,
  })
  await store.update(owner, id, { prompt: '当前需求', favorite: true, revision: 3 })
  const workspace = (projectId: string): Promise<Workspace> => store.workspace(owner, projectId)
  const input: ForkProject = { id: randomUUID(), title: '副本', revision: 4, dataRevision: null }
  const path = id + '/versions/' + first + '/fork'
  return { id, first, second, input, path, request, workspace }
}

test('fork requires explicit data choice and strict revision and title fields', () => {
  const input = { id: randomUUID(), title: '副本', revision: 1, dataRevision: null }
  assert.ok(forkProject.safeParse(input).success)
  for (const patch of [{ id: 'x' }, { extra: 1 }, { title: ' ' }, { title: 'x'.repeat(MAX_TITLE + 1) },
    { revision: 0 }, { dataRevision: undefined }, { dataRevision: -1 }, { dataRevision: 1.2 }, { dataRevision: '0' }]) {
    assert.equal(forkProject.safeParse({ ...input, ...patch }).success, false)
  }
})

test('concurrent historical forks create one fresh version and replay the current copy', async t => {
  const { id, first, second, input, path, request, workspace } = await fixture(t)
  assert.equal((await request('PUT', id + '/data', { versionId: second, revision: 0, values: { n: 1 } })).status, 200)
  const before = await workspace(id)
  const responses = await Promise.all([input, { ...input, title: ' 副本 ' }].map(body => request('POST', path, body)))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 201])
  const copy = await workspace(input.id)
  for (const r of responses) assert.deepEqual(await r.json(), { project: copy.project })
  assert.deepEqual(await workspace(id), before)
  assert.equal(copy.project.prompt, '当前需求')
  assert.equal(copy.project.favorite, false)
  assert.deepEqual(copy.data, { revision: 0, values: {} })
  assert.equal(copy.versions.length, 1)
  assert.equal(copy.active?.number, 1)
  assert.notEqual(copy.active?.id, first)
  assert.deepEqual(copy.active?.files, files)
  assert.deepEqual(copy.active?.scenario, scenario)
  assert.equal(copy.active?.verification, null)
  assert.equal(copy.jobs.length, 1)
  const job = copy.jobs[0]!
  assert.equal(job.id, copy.active?.id)
  assert.equal(job.kind, 'edit')
  assert.equal(job.baseId, null)
  assert.equal(job.status, 'complete')
  assert.equal(job.instruction, '从版本 1 创建独立副本')
  assert.equal((await request('POST', '', { id: input.id, prompt: '当前需求', title: input.title })).status, 409)
  assert.equal((await request('PATCH', id, { revision: 4, prompt: '更新需求' })).status, 200)
  const updated = await request('PATCH', input.id, { revision: copy.project.revision, title: '改名' })
  assert.equal(updated.status, 200)
  const replay = await request('POST', path, input)
  assert.equal(replay.status, 200)
  assert.deepEqual(await replay.json(), await updated.json())
})

test('data CAS rolls back stale forks and copied data has its own revision', async t => {
  const { id, second, input, path, request, workspace } = await fixture(t)
  const save = (revision: number) => request('PUT', id + '/data', { versionId: second, revision, values: { n: revision + 1 } })
  assert.equal((await request('POST', path, { ...input, id: randomUUID(), dataRevision: 0 })).status, 201)
  assert.equal((await save(0)).status, 200)
  for (const patch of [{ revision: 3 }, { dataRevision: 0 }, { dataRevision: 2 }]) {
    assert.equal((await request('POST', path, { ...input, ...patch })).status, 409)
    assert.equal((await request('GET', input.id)).status, 404)
  }
  const body = { ...input, dataRevision: 1 }
  assert.equal((await request('POST', path, body)).status, 201)
  const copy = await workspace(input.id)
  assert.deepEqual(copy.data, { revision: 0, values: { n: 1 } })
  const descendant = randomUUID()
  assert.equal((await request('POST', input.id + '/versions/' + copy.active!.id + '/fork', {
    ...body, id:descendant, revision:copy.project.revision, dataRevision:0,
  })).status, 201)
  assert.equal((await save(1)).status, 200)
  assert.equal((await request('PUT', input.id + '/data', {
    versionId: copy.project.activeId, revision: 0, values: { n: 9 },
  })).status, 200)
  assert.equal((await request('POST', path, body)).status, 200)
  assert.deepEqual((await workspace(input.id)).data, { revision: 1, values: { n: 9 } })
  assert.deepEqual((await workspace(id)).data, { revision: 2, values: { n: 2 } })
  assert.deepEqual((await workspace(descendant)).data, { revision: 0, values: { n: 1 } })
})

test('rejects foreign owners, mismatched versions and conflicting destination IDs', async t => {
  const { id, first, second, input, path, request } = await fixture(t)
  const other = { cookie: 'atoms_workspace=' + 'b'.repeat(64) }
  const plain = randomUUID()
  assert.equal((await request('POST', '', { id: plain, prompt: '其他项目' })).status, 201)
  assert.equal((await request('POST', path.replace(id, plain), input)).status, 404)
  assert.equal((await request('POST', path, { ...input, id: plain })).status, 409)
  assert.equal((await request('POST', path, input)).status, 201)
  assert.equal((await request('POST', path, input, other)).status, 404)
  assert.equal((await request('GET', input.id, undefined, other)).status, 404)
  assert.equal((await request('POST', path.replace(first, second), input)).status, 409)
  for (const patch of [{ title: '不同' }, { dataRevision: 0 }, { revision: 3 }]) {
    assert.equal((await request('POST', path, { ...input, ...patch })).status, 409)
  }
})
