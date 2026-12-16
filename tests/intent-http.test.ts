import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { provider } from '../server/provider.ts'
import { agentBrief, buildResponse, type Job, type StartJob, type Workspace } from '../shared/contracts.ts'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import { isProposal } from '../shared/intent.ts'
import { setup } from './support/db.ts'

test('current protocol: clarify once, confirm, revise and protect the restored version', { timeout: 15000 }, async t => {
  const prompt = '帮我弄个点一下就能记的东西呗'
  const blueprint = {
    goal: '记录喝水杯数', steps: ['点一次加一杯'], storage: '本地保存',
    checks: ['首次点击显示 1'], limits: [], questions: [],
  }
  const clarify = {
    title: '确认记录方式', notes: '请选择', clarify: true,
    blueprint: { ...blueprint, goal: '旧方案按时长记录',
      questions: [{ question: '记录什么？', choices: ['时长', '次数'] }] },
  }
  const first = {
    title: '喝水', notes: '按杯记录', blueprint, suggestions: [],
    files: { html: '<button>加杯</button><output>0</output>', css: '',
      js: "document.querySelector('button').onclick=()=>document.querySelector('output').value++" },
    scenario: { name: '加杯', steps: [
      { action: 'click', selector: 'button', value: '' },
      { action: 'contains', selector: 'output', value: '1' },
    ] },
  }
  const second = { ...first, files: { ...first.files, css: 'button{color:blue}' },
    blueprint: { ...blueprint, goal: '用蓝色按钮记杯数' } }
  const replies = [clarify, first, second, clarify, clarify].map(value => buildResponse.parse(value))
  const calls: string[] = []
  const dir = await mkdtemp(join(tmpdir(), 'i-'))
  const socket = join(dir, 's')
  const bridge = createServer(async (req, res) => {
    res.setHeader('x-atoms-protocol', BRIDGE_PROTOCOL)
    if (req.method === 'GET' && req.url === '/ready') {
      res.setHeader('x-atoms-availability', 'ready').end('local')
      return
    }
    if (req.method !== 'POST' || req.url !== '/generate' || req.headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) {
      res.writeHead(426).end()
      return
    }
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push(body)
    res.write('{"type":"started"}\n')
    res.end(JSON.stringify({ type: 'result', result: replies[calls.length - 1] }) + '\n')
  })
  t.after(async () => {
    if (bridge.listening) {
      const closed = once(bridge, 'close')
      bridge.close()
      bridge.closeAllConnections()
      await closed
    }
    await rm(dir, { recursive: true, force: true })
  })
  bridge.listen(socket)
  await once(bridge, 'listening')
  const { request } = await setup(t, provider('local', socket))
  const id = randomUUID()
  async function api(method: string, path: string, data?: unknown, status = 200) {
    const response = await request(method, path, data)
    assert.equal(response.status, status, method + ' ' + path)
    return response.json()
  }
  const workspace = (): Promise<Workspace> => api('GET', id + '/workspace')
  const jobs = id + '/jobs'
  async function terminal(jobId: string, last = 0): Promise<Job> {
    const response = await request('GET', jobs + '/' + jobId + '/events', undefined,
      { 'Last-Event-ID': String(last) })
    assert.equal(response.status, 200)
    const snapshot = (await response.text()).split('\n').filter(line => line.startsWith('data:')).at(-1)
    assert.ok(snapshot, 'SSE must replay the terminal snapshot')
    return JSON.parse(snapshot.slice(5))
  }
  async function run(input: StartJob, count: number) {
    await api('POST', jobs, input, 202)
    const job = await terminal(input.id)
    assert.equal(job.id, input.id)
    assert.equal(calls.length, count, 'unexpected bridge dispatch count')
    const raw = calls[count - 1]!
    assert.doesNotMatch(raw, /private-cups-947/, 'business data reached the bridge')
    return { job, brief: agentBrief.parse(JSON.parse(raw)) }
  }

  await api('POST', '', { id, prompt }, 201)
  const initial: StartJob = { id: randomUUID(), kind: 'build', instruction: prompt, baseId: null }
  const { job, brief } = await run(initial, 1)
  assert.equal(brief.current, null)
  assert.equal(job.status, 'complete', 'valid clarify:true without files must complete as a proposal. ' + job.notes)
  assert.equal(job.kind, 'build')
  assert.ok(isProposal(job))
  assert.deepEqual(job.blueprint, clarify.blueprint)
  assert.deepEqual(await terminal(job.id, job.events.length), job)
  assert.deepEqual(await api('GET', jobs + '/' + job.id), job)
  assert.deepEqual(await api('POST', jobs, initial), job)
  assert.equal(calls.length, 1)
  const pending = await workspace()
  assert.deepEqual(pending.jobs, [job])
  assert.equal(pending.active, null)
  assert.deepEqual(pending.versions, [])
  assert.equal((await api('GET', '')).projects[0].latestNeedsInput, true)
  const other = { cookie: 'atoms_workspace=' + 'b'.repeat(64) }
  for (const path of [id + '/workspace', jobs + '/' + job.id, jobs + '/' + job.id + '/events']) {
    assert.equal((await request('GET', path, undefined, other)).status, 404, path)
  }

  const plan = '改为记录喝水杯数，每点一次加一杯。\n记录什么？次数'
  const approved = { ...initial, id: randomUUID(), plan }
  const built = await run(approved, 2)
  assert.equal(built.brief.plan, plan)
  assert.equal(built.brief.instruction, prompt)
  assert.ok(built.brief.previousBlueprint == null)
  assert.equal(built.job.status, 'complete')
  assert.deepEqual(built.job.blueprint, blueprint)
  assert.deepEqual((await workspace()).active?.files, first.files)
  assert.ok(!(await api('GET', '')).projects[0].latestNeedsInput)
  const values = { cups: 'private-cups-947' }
  await api('PUT', id + '/data', { versionId: approved.id, revision: 0, values })
  const edit = { ...initial, id: randomUUID(), baseId: approved.id, instruction: '按钮改蓝色' }
  const revised = await run(edit, 3)
  assert.equal(revised.job.status, 'complete')
  assert.deepEqual(revised.brief.previousBlueprint, blueprint)
  assert.deepEqual(revised.brief.previousScenario, first.scenario)
  assert.deepEqual(revised.brief.current, first.files)
  assert.equal(revised.brief.plan, undefined)

  // Restore an older version so selecting the latest successful job would be observable.
  await api('POST', id + '/versions/' + approved.id + '/restore', { baseId: edit.id })
  const before = await workspace()
  assert.equal(before.active?.id, approved.id)
  assert.equal(before.versions.length, 2)
  assert.ok(before.versions.every(version => !('blueprint' in version)))
  assert.deepEqual(before.data.values, values)
  const follow = { ...edit, id: randomUUID(), instruction: '换个记法', selection: 'button' }
  const proposal = await run(follow, 4)
  assert.ok(isProposal(proposal.job))
  const waiting = await workspace()
  assert.deepEqual(waiting.active, before.active)
  assert.deepEqual(waiting.versions, before.versions)
  assert.deepEqual(waiting.data, before.data)
  const retry = { ...follow, id: randomUUID(), plan: '按次数记录，改成每次加两杯' }
  const rejected = await run(retry, 5)
  for (const { brief } of [proposal, rejected]) {
    assert.deepEqual(brief.previousBlueprint, blueprint)
    assert.deepEqual(brief.current, first.files)
    assert.equal(brief.selection, follow.selection)
  }
  assert.equal(rejected.brief.plan, retry.plan)
  assert.equal(rejected.job.status, 'failed', 'approved build must reject repeated clarification')
  assert.ok(rejected.job.notes.trim())
  assert.deepEqual(await api('POST', jobs, retry), rejected.job)
  assert.equal(calls.length, 5)
  const after = await workspace()
  assert.deepEqual(after.active, before.active)
  assert.deepEqual(after.versions, before.versions)
  assert.deepEqual(after.data, before.data)
})
