import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { initialTitle } from '../shared/contracts.ts'
import type { CreateProject, Project, UpdateProject } from '../shared/contracts.ts'

type Row = Omit<Project, 'favorite'> & { favorite: number }

function project(row: unknown): Project | null {
  if (!row) return null
  const record = row as Row
  return { ...record, favorite: Boolean(record.favorite) }
}

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT NOT NULL PRIMARY KEY,
      owner TEXT NOT NULL,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      favorite INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS owner_updated ON projects(owner, updatedAt DESC);
  `)

  const columns = 'id, title, prompt, favorite, revision, createdAt, updatedAt'
  const list = db.prepare(`SELECT ${columns} FROM projects WHERE owner=? ORDER BY updatedAt DESC, rowid DESC`)
  const find = db.prepare(`SELECT ${columns} FROM projects WHERE owner=? AND id=?`)
  const insert = db.prepare(`
    INSERT INTO projects(owner, id, title, prompt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO NOTHING RETURNING ${columns}
  `)
  const patch = db.prepare(`
    UPDATE projects
    SET title=COALESCE(?, title), prompt=COALESCE(?, prompt), favorite=COALESCE(?, favorite),
        revision=revision+1, updatedAt=MAX(updatedAt+1, ?)
    WHERE owner=? AND id=? AND revision=?
    RETURNING ${columns}
  `)

  return {
    list: (owner: string) => list.all(owner).map(row => project(row)!),
    find: (owner: string, id: string) => project(find.get(owner, id)),
    create(owner: string, input: CreateProject) {
      const now = Date.now()
      const title = input.title ?? initialTitle(input.prompt)
      return project(insert.get(owner, input.id, title, input.prompt, now, now))
    },
    update(owner: string, id: string, input: UpdateProject) {
      return project(patch.get(
        input.title ?? null, input.prompt ?? null,
        input.favorite === undefined ? null : Number(input.favorite),
        Date.now(), owner, id, input.revision,
      ))
    },
    close: () => db.close(),
  }
}

export type Store = ReturnType<typeof openStore>
