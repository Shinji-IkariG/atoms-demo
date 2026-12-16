import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { isolated, setup } from './support/db.ts'

const conflict = { status: 409, code: 'CONFLICT' }
const files = { html: '<main>List</main>', css: '', js: '' }

async function fixture(t: TestContext) {
  const { store, drop } = await isolated()
  t.after(() => drop())
  const owner = randomUUID(), id = randomUUID(), baseId = randomUUID()
  await store.create(owner, { id, prompt: 'List' })
  await store.submit(owner, id, { id: baseId, kind: 'build', instruction: 'List', baseId: null })
  await store.finish(owner, id, baseId, {
    status: 'complete', result: { title: 'List', notes: 'Initial', files },
  })
  return { store, owner, id, baseId, read: () => store.workspace(owner, id) }
}

test('competing edits can be merged after a conflict and late retries preserve the merge', async t => {
  const { store, owner, id, baseId, read } = await fixture(t)
  const edits = [
    { id: randomUUID(), baseId, files: { ...files, css: 'main{color:blue}' } },
    { id: randomUUID(), baseId, files: { ...files, html: '<main>Tasks</main>' } },
  ]
  const before = await read()
  const results = await Promise.allSettled(edits.map(edit => store.edit(owner, id, edit)))
  const winner = results.findIndex(result => result.status === 'fulfilled')
  assert.notEqual(winner, -1)
  const rejected = results[1 - winner]!
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.reason.status, 409)
  assert.equal(rejected.reason.code, 'CONFLICT')
  const saved = await read()
  const accepted = edits[winner]!
  assert.equal(saved.active?.id, accepted.id)
  assert.deepEqual(saved.active.files, accepted.files)
  assert.equal(saved.project.revision, before.project.revision + 1)
  assert.deepEqual(saved.jobs.map(job => job.id), [baseId, accepted.id])

  const merged = {
    ...edits[1 - winner]!, baseId: saved.active.id,
    files: { ...files, css: edits[0]!.files.css, html: edits[1]!.files.html },
  }
  await Promise.all([store.edit(owner, id, merged), store.edit(owner, id, merged)])
  const after = await read()
  assert.equal(after.active?.id, merged.id)
  assert.deepEqual(after.active?.files, merged.files)
  assert.equal(after.project.revision, saved.project.revision + 1)
  assert.deepEqual(after.versions.map(v => [v.id, v.number]), [[merged.id, 3], [accepted.id, 2], [baseId, 1]])
  assert.deepEqual(after.jobs.map(job => job.id), [baseId, accepted.id, merged.id])
  await store.edit(owner, id, accepted)
  await assert.rejects(store.edit(owner, id, { ...accepted, files: merged.files }), conflict)
  assert.deepEqual(await read(), after)
  assert.deepEqual((await store.version(owner, id, accepted.id)).files, accepted.files)
})

test('two workspaces racing for one project id cannot replay each other’s create', async t => {
  const { request } = await setup(t)
  const input = { id: randomUUID(), prompt: 'List' }
  const sessions: Record<string, string>[] = [{}, { cookie: 'atoms_workspace=' + 'a'.repeat(64) }]
  const create = (headers: Record<string, string>) => request('POST', '', input, headers)
  const responses = await Promise.all(sessions.map(create))
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409])
  const winner = responses.findIndex(r => r.status === 201)
  const { project } = await responses[winner]!.json()
  const other = sessions[1 - winner]!
  assert.equal((await create(other)).status, 409)
  assert.equal((await request('PATCH', input.id, { revision: 1, title: 'Changed' }, other)).status, 404)
  const lists = await Promise.all(sessions.map(async headers => (await request('GET', '', undefined, headers)).json()))
  assert.deepEqual(lists[winner], { projects: [project] })
  assert.deepEqual(lists[1 - winner], { projects: [] })
})

test('only the active preview can advance app data even with a current data revision', async t => {
  const { store, owner, id, baseId, read } = await fixture(t)
  const initial = { versionId: baseId, revision: 0, values: { items: ['a'] } }
  await store.save(owner, id, initial)
  const versionId = randomUUID()
  await store.edit(owner, id, { id: versionId, baseId, files: { ...files, css: 'main{color:red}' } })
  const current = await read()
  assert.deepEqual(current.data, { revision: 1, values: initial.values })
  const next = { versionId, revision: current.data.revision, values: { items: ['a', 'b'] } }
  const expected = { revision: 2, values: next.values }
  const [first, retry] = await Promise.all([
    store.save(owner, id, next),
    store.save(owner, id, next),
    assert.rejects(store.save(owner, id, { ...next, versionId: baseId }), conflict),
  ])
  assert.deepEqual(first, expected)
  assert.deepEqual(retry, expected)
  await assert.rejects(store.save(owner, id, { ...initial, revision: 2 }), conflict)
  assert.deepEqual(await read(), { ...current, data: expected })
})
