import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { connect, openStore } from '../server/database.ts'

type Legacy = {
  id: string, owner: string, title: string, prompt: string, revision: number,
  favorite: number, createdAt: number, updatedAt: number,
}

// Offline, one-way import. The original file stays intact and existing records are never overwritten.
export async function migrate(path: string, schema = 'public') {
  const sqlite = new DatabaseSync(path, { readOnly: true })
  let rows: Legacy[]
  try {
    rows = sqlite.prepare('SELECT * FROM projects ORDER BY rowid').all() as Legacy[]
  } finally { sqlite.close() }
  const store = await openStore(schema)
  await store.close()
  const pool = connect(schema)
  const db = await pool.connect()
  let inserted = 0
  try {
    await db.query('BEGIN')
    for (const row of rows) {
      const res = await db.query(`INSERT INTO projects(id,owner,title,prompt,favorite,revision,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`, [
        row.id,row.owner,row.title,row.prompt,Boolean(row.favorite),row.revision,row.createdAt,row.updatedAt,
      ])
      if (res.rowCount) inserted++
      else {
        const prior = await db.query('SELECT 1 FROM projects WHERE id=$1 AND owner=$2', [row.id,row.owner])
        if (!prior.rowCount) throw Error('Import collision, no changes applied')
      }
    }
    await db.query('COMMIT')
    return { total: rows.length, inserted, existing: rows.length - inserted }
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally { db.release(); await pool.end() }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const path = process.argv[2] || '.local/projects.sqlite'
  if (existsSync(path)) console.log(await migrate(path))
  else console.log('未找到旧版工作区，无需迁移。')
}
