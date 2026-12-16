import assert from 'node:assert/strict'
import test from 'node:test'
import { connect } from '../server/database.ts'
import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import { running } from '../scripts/compose.ts'
import { isolated } from './support/db.ts'

test('部署计数与并发恢复共用内容超时边界，保留一天内去重记录', async t => {
  const db = await isolated()
  const pool = connect(db.schema)
  t.after(async () => { await pool.end(); await db.drop() })
  const queries: string[] = []
  running('db', (...args) => {
    queries.push(args.at(-1)!.replaceAll('public.', db.schema + '.'))
    return queries.length === 1 ? 't|t' : '0'
  })
  assert.deepEqual((await pool.query({ text:queries[0]!, rowMode:'array' })).rows, [[true,true]])
  const count = async () => (await pool.query({ text:queries[1]!, rowMode:'array' })).rows[0]?.[0]
  const now = 'floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint'
  const insert = (age: number, status: string) => pool.query(`INSERT INTO content_requests
    (id,owner,project_id,version_id,revision,job_seq,created_at,status)
    VALUES (gen_random_uuid(),'test',gen_random_uuid(),gen_random_uuid(),1,1,${now} - $1,$2)`, [age,status])
  await insert(86400001,'complete')
  await insert(3600000,'cancelled')
  await insert(30000,'running')
  const recover = () => Promise.all([db.store.recover(Date.now()), db.store.recover(Date.now())])
  await recover()
  assert.equal(await count(), '1')
  await pool.query(`UPDATE content_requests SET created_at=${now} - $1 WHERE status='running'`, [CONTENT_TIMEOUT])
  assert.equal(await count(), '0')
  await recover()
  assert.deepEqual((await pool.query('SELECT status FROM content_requests ORDER BY status')).rows,
    [{ status:'cancelled' }, { status:'timeout' }])
  await insert(0,'running')
  assert.equal(await count(), '1')
})
