import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { connect, openStore } from '../server/database.ts'
import { isolated } from './support/db.ts'

const files = { html: '<main>初版</main>', js: '', css: '' }
const result = { title: '清单', notes: '已完成', files }
const suggestions = [
  { label: '添加搜索', instruction: '按“标题”搜索，支持 "关键词"。' },
  { label: '分类', instruction: '按标签分组' },
]

async function fixture(t: TestContext) {
  const db = await isolated()
  t.after(() => db.drop())
  const owner = randomUUID(), id = randomUUID()
  await db.store.create(owner, { id, prompt: '创建清单' })
  const input = { id: randomUUID(), kind: 'build' as const, instruction: '生成', baseId: null }
  await db.store.submit(owner, id, input)
  return { ...db, owner, id, input }
}

test('upgrading a populated schema twice preserves old code and new suggestions', async t => {
  const { schema, store, owner, id, input } = await fixture(t)
  await store.finish(owner, id, input.id, { status: 'complete', result })
  const pool = connect(schema)
  try {
    await pool.query('ALTER TABLE versions DROP COLUMN suggestions')
    const upgraded = await openStore(schema)
    try {
      const old = await upgraded.version(owner, id, input.id)
      assert.deepEqual(old.files, files)
      assert.equal(old.suggestions, null)
      const next = { ...input, id: randomUUID(), baseId: input.id }
      await upgraded.submit(owner, id, next)
      await upgraded.finish(owner, id, next.id, { status: 'complete', result: { ...result, suggestions } })
    } finally { await upgraded.close() }
    const reopened = await openStore(schema)
    try {
      assert.deepEqual((await reopened.workspace(owner, id)).active?.suggestions, suggestions)
      const rows = await pool.query('SELECT jsonb_typeof(suggestions) AS kind FROM versions ORDER BY number')
      assert.deepEqual(rows.rows, [{ kind: null }, { kind: 'array' }])
    } finally { await reopened.close() }
  } finally { await pool.end() }
})

test('concurrent completions publish one matching code and suggestion pair, immutable on replay', async t => {
  const { store, owner, id, input } = await fixture(t)
  const outcomes = [
    { ...result, suggestions },
    { ...result, files: { ...files, html: '另一个结果' }, suggestions: [] },
  ]
  await Promise.all(outcomes.map(result => store.finish(owner, id, input.id, { status: 'complete', result })))
  const before = await store.workspace(owner, id)
  assert.equal(before.versions.length, 1)
  const winner = outcomes.find(candidate => candidate.files.html === before.active?.files.html)
  assert.ok(winner)
  assert.deepEqual(before.active?.suggestions, winner.suggestions)
  assert.deepEqual(await store.version(owner, id, input.id), before.active)
  assert.equal(JSON.stringify([before.versions, before.jobs]).includes('"suggestions":'), false)
  const replay = await store.submit(owner, id, input)
  assert.equal(replay.brief, undefined)
  assert.equal('suggestions' in replay.job, false)
  await store.finish(owner, id, input.id, { status: 'complete', result: { ...result, suggestions: null } })
  assert.deepEqual(await store.workspace(owner, id), before)
})

test('restore reads original suggestions while edits, forks and other workspaces stay isolated', async t => {
  const { store, owner, id, input } = await fixture(t)
  await store.finish(owner, id, input.id, { status: 'complete', result: { ...result, suggestions } })
  const edit = { id: randomUUID(), baseId: input.id, files: { ...files, html: '手改' } }
  await store.edit(owner, id, edit)
  const edited = await store.workspace(owner, id)
  assert.equal(edited.active?.suggestions, null)
  assert.deepEqual((await store.version(owner, id, input.id)).suggestions, suggestions)
  const copy = { id: randomUUID(), title: '副本', revision: edited.project.revision, dataRevision: null }
  await store.fork(owner, id, input.id, copy)
  assert.equal((await store.workspace(owner, copy.id)).active?.suggestions, null)
  await assert.rejects(store.version(owner, copy.id, input.id), { status: 404 })
  const other = randomUUID()
  await assert.rejects(store.version(other, id, input.id), { status: 404 })
  await assert.rejects(store.workspace(other, id), { status: 404 })
  await assert.rejects(store.restore(other, id, input.id, edit.id), { status: 404 })
  await store.restore(owner, id, input.id, edit.id)
  assert.deepEqual((await store.workspace(owner, id)).active?.suggestions, suggestions)
  let baseId = input.id
  for (const value of [[], null, undefined]) {
    const next = { ...input, id: randomUUID(), baseId }
    await store.submit(owner, id, next)
    await store.finish(owner, id, next.id, { status: 'complete', result: { ...result, suggestions: value } })
    assert.deepEqual((await store.workspace(owner, id)).active?.suggestions, value ?? null)
    baseId = next.id
  }
})
