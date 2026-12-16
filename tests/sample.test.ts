import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { verifiedExamples } from '../server/verified-examples.ts'
import type { Workspace } from '../shared/contracts.ts'
import { setup } from './support/db.ts'
import { fixture } from './support/fixture.ts'

for (const key of ['editorial', 'repair', 'drafts', 'explain', 'cups', 'index'] as const) {
  test(key + ' creates one editable version without generation even on concurrent retries', async t => {
    let calls = 0
    async function unexpected(): Promise<never> { calls++; throw Error('unexpected generation') }
    const { request } = await setup(t, { ...fixture, generate: unexpected, generateContent: unexpected })
    const id = randomUUID()
    const copy = () => request('POST', 'from-example', { id, key })
    const responses = await Promise.all([copy(), copy()])
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 201])
    const w: Workspace = await (await request('GET', id + '/workspace')).json()
    for (const response of responses) assert.deepEqual(await response.json(), { project: w.project })
    const { prompt, result } = verifiedExamples[key]
    assert.equal(w.project.prompt, prompt)
    assert.equal(w.project.title, result.title)
    assert.deepEqual(w.data, { revision: 0, values: {} })
    assert.equal(w.jobs.length, 1)
    assert.equal(w.versions.length, 1)
    const job = w.jobs[0]!
    assert.equal(job.kind, 'edit')
    assert.equal(job.status, 'complete')
    assert.equal(job.baseId, null)
    assert.notEqual(job.id, id)
    assert.equal(job.instruction, '从已生成示例创建副本')
    assert.equal(job.notes, job.instruction)
    assert.deepEqual(job.blueprint, result.blueprint)
    assert.ok(w.active)
    assert.equal(w.active.id, job.id)
    assert.equal(w.active.number, 1)
    assert.equal(w.active.notes, job.notes)
    assert.equal(!!w.active.contentAI, key !== 'index' && key !== 'repair')
    assert.deepEqual(w.active.files, result.files)
    assert.deepEqual(w.active.scenario, result.scenario)
    assert.deepEqual(w.active.suggestions, result.suggestions)
    assert.equal((await request('PATCH', id, { revision: w.project.revision, prompt: '新需求' })).status, 200)
    assert.equal((await (await copy()).json()).project.prompt, '新需求')
    assert.equal(calls, 0)
  })
}

test('example requires local mode', async t => {
  const { request } = await setup(t)
  assert.equal((await request('POST', 'from-example', { id: randomUUID(), key: 'drafts' })).status, 404)
})

test('example requires session, strict input and matching ownership and origin of copy', async t => {
  const { request } = await setup(t, fixture)
  const input = { id: randomUUID(), key: 'drafts' }
  const copy = (patch = {}, headers = {}) => request('POST', 'from-example', { ...input, ...patch }, headers)
  assert.equal((await copy({}, { cookie: '' })).status, 401)
  for (const patch of [{ files: {} }, { prompt: 'x' }, { key: 'constructor' }, { id: 'x' }]) {
    assert.equal((await copy(patch)).status, 400)
  }
  assert.equal((await copy()).status, 201)
  const mismatch = await copy({ key: 'explain' })
  const foreign = await copy({}, { cookie: 'atoms_workspace=' + 'a'.repeat(64) })
  assert.equal(mismatch.status, 409)
  assert.equal(foreign.status, 409)
  assert.deepEqual(await foreign.json(), await mismatch.json())
  const id = randomUUID()
  assert.equal((await request('POST', '', { id, prompt: '已有草稿' })).status, 201)
  assert.equal((await copy({ id })).status, 409)
})
