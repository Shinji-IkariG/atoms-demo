import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import { connect, openStore } from '../server/database.ts'
import { isolated } from '../tests/support/db.ts'

// Pin the reviewed SQL blob independently of branch and release names.
const baseline = '29fff03939b0d402c9f918851c83f5905f32863a'
const tables = ['projects', 'jobs', 'versions', 'app_data', 'content_requests']
const project = randomUUID(), first = randomUUID(), second = randomUUID()
const values = { records: [{ id: 1, count: 0 }, { id: 2, done: false }], draft: null }

async function seed(pool: Pool) {
  await pool.query(`INSERT INTO projects(id,owner,title,prompt,revision,created_at,updated_at)
    VALUES ($1,'fixture','Demo','Demo',3,1,3)`, [project])
  for (const [index, id] of [first, second].entries()) {
    await pool.query(`INSERT INTO jobs(id,project_id,kind,base_id,instruction,status,events,created_at)
      VALUES ($1,$2,'build',$3,'Demo','complete','[]',$4)`, [id, project, index ? first : null, index + 2])
    await pool.query(`INSERT INTO versions(project_id,id,number,files,notes,created_at,content_ai)
      VALUES ($1,$2,$3,$4,'ok',$5,$6)`, [project, id, index + 1, { html: String(index + 1), css: '', js: '' }, index + 2, index === 1])
  }
  await pool.query('UPDATE projects SET active_id=$1 WHERE id=$2', [second, project])
  await pool.query('INSERT INTO app_data VALUES ($1,7,$2)', [project, values])
  await pool.query(`INSERT INTO content_requests
    SELECT $1,'fixture',project_id,id,3,seq,4,'complete' FROM jobs WHERE id=$2`, [randomUUID(), second])
}

async function structure(pool: Pool) {
  // Physical column order differs between fresh installs and ALTER TABLE.
  return (await pool.query(`
    SELECT table_name AS tab, column_name AS name, data_type, is_nullable, column_default
      FROM information_schema.columns WHERE table_schema=current_schema()
    UNION ALL SELECT tablename,indexname,indexdef,NULL,NULL FROM pg_indexes WHERE schemaname=current_schema()
    UNION ALL SELECT conrelid::regclass::text,conname,pg_get_constraintdef(oid),NULL,NULL
      FROM pg_constraint WHERE connamespace=current_schema()::regnamespace
    ORDER BY 1,2,3`)).rows
}

async function snapshot(pool: Pool, upgraded = false) {
  const rows = new Map<string, string>()
  for (const table of tables) {
    const row = upgraded && table === 'jobs' ? "to_jsonb(t) - 'approval'" : 'to_jsonb(t)'
    const result = await pool.query(`SELECT jsonb_agg(${row} ORDER BY to_jsonb(t))::text AS data FROM ${table} t`)
    assert.ok(result.rows[0].data, table)
    rows.set(table, result.rows[0].data)
  }
  return rows
}

async function restore(pool: Pool, backup: Map<string, string>) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    for (const [table, data] of backup) {
      await db.query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1)`, [data])
    }
    for (const table of ['projects', 'jobs']) {
      await db.query(`SELECT setval(pg_get_serial_sequence('${table}','seq'),max(seq)) FROM ${table}`)
    }
    await db.query('COMMIT')
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally { db.release() }
}

async function rehearse() {
  const env = process.env
  const port = Number(env.PGPORT)
  if (process.argv.length !== 2 || env.NODE_ENV !== 'test' || env.UPGRADE_TEST_PORT !== env.PGPORT ||
      !Number.isInteger(port) || String(port) !== env.PGPORT || port < 1024 || port > 65535 ||
      (env.PG_LOCAL_PORT !== undefined && env.PG_LOCAL_PORT !== env.PGPORT) ||
      env.PGHOST !== '127.0.0.1' || env.PGDATABASE !== 'atoms' || !env.PGUSER?.trim() ||
      !env.PG_PASSWORD_FILE?.trim() || env.PGPASSWORD !== undefined || env.DATABASE_URL !== undefined) {
    throw Error('Dedicated test database required')
  }
  const sql = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', baseline], {
    encoding: 'utf8',
    env: { ...env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' },
  })
  const db = await isolated()
  const pool = connect(db.schema)
  try {
    await db.store.close()
    assert.match(db.schema, /^test_[a-f0-9]{32}$/)
    assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, db.schema)
    const fresh = await structure(pool)
    async function reset() {
      await pool.query(`DROP SCHEMA ${db.schema} CASCADE; CREATE SCHEMA ${db.schema};${sql}`)
      assert.equal((await pool.query("SELECT * FROM jobs LIMIT 0")).fields.some(f => f.name === 'approval'), false)
    }
    await reset()
    const old = await structure(pool)
    await seed(pool)
    const backup = await snapshot(pool)
    async function upgrade() {
      const store = await openStore(db.schema)
      try {
        assert.deepEqual(await structure(pool), fresh)
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM jobs WHERE approval IS NULL')).rows[0].n, 2)
        assert.deepEqual(await snapshot(pool, true), backup)
        const view = await store.workspace('fixture', project)
        assert.deepEqual(view.versions.map(v => v.id), [second, first])
        assert.equal(view.active?.id, second)
        assert.deepEqual(view.data, { revision: 7, values })
      } finally { await store.close() }
    }
    await upgrade()
    await upgrade()
    await reset()
    await restore(pool, backup)
    assert.deepEqual(await structure(pool), old)
    assert.deepEqual(await snapshot(pool), backup)
    await upgrade()
  } finally {
    try { await pool.end() } finally { await db.drop(true) }
  }
}

await rehearse()
console.log('PASS upgrade x2, restore, upgrade')
