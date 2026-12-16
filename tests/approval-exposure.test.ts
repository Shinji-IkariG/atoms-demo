import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'
import { projectApi } from '../server/api.ts'
import { connect, openStore, type Store } from '../server/database.ts'
import { createRunner } from '../server/runner.ts'
import type { Job, Workspace } from '../shared/contracts.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'
import { isolated } from './support/db.ts'
import { fixture } from './support/fixture.ts'

async function listen(store: Store) {
  const runner = createRunner(store, {
    ...fixture,
    async generate(input, signal, started) {
      const result = await fixture.generate(input, signal, started)
      return { ...result, blueprint: {
        goal: input.instruction, steps: ['保存文字'], storage: '本地', checks: ['显示文字'], limits: [], questions: [],
        architecture: { audience: '作者', modules: ['输入框'], flow: '保存', recovery: '重新编辑', ai: null },
      } }
    },
  })
  const api = projectApi(store, runner)
  const server = express().use('/api', api).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return {
    url: 'http://127.0.0.1:' + address.port + '/api/projects',
    async close() {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
      await api.closeContent()
      await runner.close()
      await store.close()
    },
  }
}

test('manual approval stays private across completion, replay and history after restart', async t => {
  const db = await isolated()
  let service = await listen(db.store)
  t.after(async () => {
    try { await service.close() } finally { await db.drop(true) }
  })
  const prompt = '保存文字'
  const digest = createHash('sha256').update(prompt).digest('hex')
  const id = randomUUID()
  const jobs = '/' + id + '/jobs'
  const proposal = { id: randomUUID(), kind: 'plan', baseId: null, instruction: prompt }
  const plan = '添加保存按钮\n' + manualOnlyNote
  const build = { ...proposal, id: randomUUID(), kind: 'build', proposalId: proposal.id, manualOnly: true, plan }
  const session = await fetch(service.url)
  await session.json()
  const cookie = session.headers.get('set-cookie')!.split(';')[0]!

  async function request(path: string, data?: unknown) {
    const response = await fetch(service.url + path, {
      method: data ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(data), signal: AbortSignal.timeout(5000),
    })
    assert.ok(response.ok, path + ' returned ' + response.status)
    const raw = await response.text()
    // Inspect the wire format before any client projection, including every SSE frame.
    assert.ok(!raw.includes(digest), path + ' exposed the prompt digest')
    assert.doesNotMatch(raw, /"(approval|digest|expectedAI|manualProposalId|manualRetryOf|manualOnly|proposalId|retryOf)"\s*:/)
    if (path.endsWith('/events')) {
      assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/)
      const snapshots: Job[] = raw.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
      assert.equal(snapshots.at(-1)?.status, 'complete')
      for (const job of snapshots) {
        assert.equal(job.id, path.split('/').at(-2))
        if (job.id === build.id) assert.equal(job.plan, plan)
      }
      return snapshots.at(-1)
    }
    return JSON.parse(raw)
  }

  await request('', { id, prompt })
  await request(jobs, proposal)
  await request(jobs + '/' + proposal.id + '/events')
  const accepted: Job = await request(jobs, build)
  assert.equal(accepted.status, 'running')
  assert.equal(accepted.plan, plan)
  const detail = jobs + '/' + build.id
  const completed = await request(detail + '/events')

  const pool = connect(db.schema)
  try {
    const result = await pool.query('SELECT approval FROM jobs WHERE id=$1', [build.id])
    assert.deepEqual(result.rows[0].approval, { digest, expectedAI: false, manualProposalId: proposal.id })
  } finally { await pool.end() }

  async function reopen() {
    assert.deepEqual(await request(detail), completed)
    assert.deepEqual(await request(jobs, build), completed)
    const workspace: Workspace = await request('/' + id + '/workspace')
    assert.deepEqual(workspace.jobs.find(job => job.id === build.id), completed)
    assert.ok(workspace.jobs.some(job => job.id === proposal.id))
    assert.equal(workspace.active?.id, build.id)
    assert.equal((await request('/' + id + '/versions/' + build.id)).id, build.id)
  }
  await reopen()
  await service.close()
  service = await listen(await openStore(db.schema))
  await reopen()
  assert.deepEqual(await request(detail + '/events'), completed)
})
