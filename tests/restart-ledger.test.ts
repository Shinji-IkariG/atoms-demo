import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { connect, openStore, type Store } from '../server/database.ts'
import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import { isolated } from './support/db.ts'

const build = (baseId: string | null) => ({ id: randomUUID(), kind: 'build' as const, baseId, instruction: '更新标题' })
const result = {
  title: '草稿', notes: '完成', files: { html: '<main>初稿</main>', css: '', js: '' },
  blueprint: {
    goal: '编辑', steps: ['输入'], storage: '本地', checks: ['检查正文'], limits: [], questions: [],
    architecture: { audience: '作者', modules: ['正文'], flow: '编辑保存', recovery: '保留初稿',
      ai: { purpose: '润色', input: '正文', output: '修改稿' } },
  },
}

async function seed(store: Store) {
  const key = [randomUUID(), randomUUID()] as const
  const first = build(null)
  await store.create(key[0], { id: key[1], prompt: '草稿编辑器' })
  await store.submit(...key, first)
  await store.finish(...key, first.id, { status: 'complete', result })
  return { key, version: first.id }
}

async function fixture(t: TestContext) {
  const db = await isolated()
  let current: Store | undefined = db.store
  const pool = connect(db.schema)
  t.after(async () => {
    await current?.close()
    await pool.end()
    await db.drop(true)
  })
  async function restart() {
    await current?.close()
    current = undefined
    current = await openStore(db.schema)
    return current
  }
  return { store: db.store, pool, restart }
}

test('重启后只恢复失联任务，重放和迟到结果不重复发布版本', async t => {
  const { store, pool, restart } = await fixture(t)
  const { key, version } = await seed(store)
  const other = await seed(store)
  const lost = build(version), live = build(other.version)
  await store.submit(...key, lost)
  await store.progress(lost.id, 'generating')
  await store.submit(...other.key, live)
  const cutoff = Date.now()
  await pool.query('UPDATE jobs SET created_at=$1, heartbeat_at=CASE WHEN id=$2 THEN $3::bigint END WHERE status=$4',
    [cutoff - 1000, live.id, cutoff, 'running'])
  const before = await store.workspace(...key)
  const untouched = await store.workspace(...other.key)

  const reopened = await restart()
  assert.deepEqual(await reopened.submit(...key, lost), { job: before.jobs.at(-1) })
  assert.deepEqual((await Promise.all([reopened.recover(cutoff), reopened.recover(cutoff)])).sort(), [0, 1])
  const failed = await reopened.job(...key, lost.id)
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.events.map(e => e.stage), ['accepted', 'generating', 'failed'])
  assert.deepEqual(await reopened.workspace(...key), { ...before, jobs: [before.jobs[0], failed] })
  await assert.rejects(reopened.job(other.key[0], key[1], lost.id), { status: 404 })
  await assert.rejects(reopened.submit(...other.key, { ...live, id: lost.id }), { status: 409 })
  assert.deepEqual(await reopened.submit(...key, lost), { job: failed })
  const retry = { ...lost, id: randomUUID(), retryOf: lost.id }
  assert.deepEqual((await reopened.submit(...key, retry)).brief?.current, result.files)
  const files = { ...result.files, html: '<main>第二稿</main>' }
  const done = await reopened.finish(...key, retry.id, { status: 'complete', result: { ...result, files } })

  const again = await restart()
  assert.equal(await again.recover(cutoff), 0)
  assert.deepEqual(await again.finish(...key, lost.id, { status: 'complete', result }), failed)
  assert.deepEqual(await again.submit(...key, retry), { job: done })
  const after = await again.workspace(...key)
  assert.deepEqual(after.versions.map(v => v.id), [retry.id, version])
  assert.deepEqual(after.active?.files, files)
  assert.deepEqual(await again.version(...key, version), before.active)
  assert.deepEqual(await again.workspace(...other.key), untouched)
})

test('内容请求跨重启保留占位和去重记录，超时后迟到结果不影响其他工作区', async t => {
  const { store, pool, restart } = await fixture(t)
  const { key, version } = await seed(store)
  const other = await seed(store)
  const before = await store.workspace(...key)
  const untouched = await store.workspace(...other.key)
  const input = { id: randomUUID(), revision: before.project.revision, confirmed: true as const, instruction: '润色', input: '初稿' }
  const next = { ...input, id: randomUUID(), revision: untouched.project.revision }
  await store.startContent(...key, version, input)

  const reopened = await restart()
  await reopened.recover(Date.now())
  assert.equal(await reopened.contentCurrent(...key, version, input.id), true)
  await assert.rejects(reopened.startContent(...other.key, other.version, next), { status: 429 })
  await pool.query('UPDATE content_requests SET created_at=created_at-$1 WHERE id=$2', [CONTENT_TIMEOUT + 1, input.id])
  await reopened.recover(Date.now())
  const again = await restart()
  await assert.rejects(again.startContent(...key, version, input), { status: 409 })
  await again.startContent(...other.key, other.version, next)
  assert.equal(await again.finishContent(...key, version, input.id, 'complete'), false)
  assert.equal(await again.contentCurrent(...other.key, other.version, next.id), true)
  assert.equal(await again.finishContent(...other.key, other.version, next.id, 'complete'), true)
  assert.deepEqual((await pool.query('SELECT status FROM content_requests ORDER BY status')).rows,
    [{ status: 'complete' }, { status: 'timeout' }])
  assert.deepEqual(await again.workspace(...key), before)
  assert.deepEqual(await again.workspace(...other.key), untouched)
})
