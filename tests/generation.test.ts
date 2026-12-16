import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { on } from 'node:events'
import { test, type TestContext } from 'node:test'
import type { ReportInput, Report as VerificationReport } from '../shared/checks.ts'
import type { AgentBrief, AgentResult, Job, StartJob, Workspace } from '../shared/contracts.ts'
import { trialSteps } from '../shared/reopen.ts'
import { isolated, setup } from './support/db.ts'

const prompt = '制作计数器'
const result = {
  title: '计数器', notes: '显示计数',
  files: { html: '<output>0</output>', css: '', js: '' },
}
function build(baseId: string | null = null): StartJob {
  return { id: randomUUID(), kind: 'build', instruction: prompt, baseId }
}

async function fixture(t: TestContext, repeatStarted = false) {
  const id = randomUUID()
  const calls: AgentBrief[] = []
  function gate() {
    return { started: Promise.withResolvers<void>(), output: Promise.withResolvers<AgentResult>() }
  }
  let pending = gate()
  // Release a blocked provider before setup tears down the runner on assertion failure.
  t.after(() => { pending.output.resolve(result) })
  const { request, runner } = await setup(t, {
    mode: 'service', ready: async () => true,
    async generate(input, _signal, started) {
      // Intentionally ignore cancellation so a stopped worker can return a late result.
      const turn = pending
      calls.push(input)
      await started()
      if (repeatStarted) await started()
      turn.started.resolve()
      return turn.output.promise
    },
  })
  assert.equal((await request('POST', '', { id, prompt })).status, 201)
  async function api(method: string, path: string, data?: unknown, status = 200) {
    const response = await request(method, id + '/' + path, data)
    const body = await response.json()
    assert.equal(response.status, status, JSON.stringify(body))
    if (status === 409) assert.equal(body.code, 'CONFLICT')
    return body
  }
  const workspace = (): Promise<Workspace> => api('GET', 'workspace')
  const submit = (input: StartJob, status = 202): Promise<Job> => api('POST', 'jobs', input, status)
  async function release(jobId: string, value: AgentResult | Error = result): Promise<Job> {
    const turn = pending
    await turn.started.promise
    pending = gate()
    // Queue notifications before releasing the provider so a fast commit cannot be missed.
    const events = on(runner.events, jobId, { signal: AbortSignal.timeout(5000) })
    if (value instanceof Error) turn.output.reject(value)
    else turn.output.resolve(value)
    for await (const _event of events) {
      const job: Job = await api('GET', 'jobs/' + jobId)
      if (job.status !== 'running') return job
    }
    throw Error('Missing terminal job event')
  }
  async function generate(input = build(), value: AgentResult | Error = result) {
    await submit(input)
    const job = await release(input.id, value)
    assert.equal(job.id, input.id)
    return job
  }
  return { id, request, api, calls, workspace, submit, release, generate, started: pending.started.promise }
}

test('concurrent retries run once and a completed ID is bound to its original request', async t => {
  const { calls, submit, release, workspace } = await fixture(t)
  const input = { ...build(), revision: 1 }
  const jobs = await Promise.all(Array.from({ length: 5 }, () => submit(input)))
  for (const job of jobs) {
    assert.equal(job.id, input.id)
    assert.equal(job.status, 'running')
  }
  await submit(build(), 409)
  const done = await release(input.id)
  assert.equal(done.status, 'complete')
  assert.deepEqual(done.events.map(e => e.stage), ['accepted', 'generating', 'checking', 'complete'])
  assert.deepEqual(await submit(input, 200), done)
  for (const change of [{ instruction: '不同' }, { selection: '按钮' }, { plan: '方案' },
    { kind: 'plan' as const }, { baseId: input.id }]) {
    await submit({ ...input, ...change }, 409)
  }
  await submit(build(), 409)
  await submit({ ...build(input.id), revision: 1 }, 409)
  assert.equal(calls.length, 1)
  const state = await workspace()
  assert.deepEqual(state.jobs, [done])
  assert.deepEqual(state.versions.map(v => v.id), [input.id])
  assert.deepEqual(state.active?.files, result.files)
})

test('stop is final even when the provider returns valid files afterwards', async t => {
  const { api, submit, release, workspace, calls, started } = await fixture(t)
  const input = build()
  await submit(input)
  const stop = () => api('POST', 'jobs/' + input.id + '/stop', {})
  await started
  const stopped = await stop()
  assert.equal(stopped.status, 'stopped')
  assert.deepEqual(await release(input.id), stopped)
  assert.deepEqual(await stop(), stopped)
  assert.deepEqual(await submit(input, 200), stopped)
  const state = await workspace()
  assert.deepEqual(state.jobs, [stopped])
  assert.deepEqual(state.versions, [])
  assert.equal(state.active, null)
  assert.equal(calls.length, 1)
})

test('provider failure and invalid output preserve the working version and saved data', async t => {
  const { api, generate, workspace, submit } = await fixture(t)
  const first = await generate()
  await api('PUT', 'data', { versionId: first.id, revision: 0, values: { count: 3 } })
  const before = await workspace()
  for (const value of [new Error('private provider detail'), { ...result, files: { ...result.files, js: 'const =' } }]) {
    const input = build(first.id)
    const failed = await generate(input, value)
    assert.equal(failed.status, 'failed')
    assert.equal(failed.events.at(-1)?.stage, 'failed')
    assert.doesNotMatch(failed.notes, /private provider detail/)
    assert.deepEqual(await submit(input, 200), failed)
    const after = await workspace()
    assert.deepEqual(after.active, before.active)
    assert.deepEqual(after.versions, before.versions)
    assert.deepEqual(after.data, before.data)
    assert.equal(after.project.revision, before.project.revision)
  }
})

test('concurrent state writes have one winner and its retry is idempotent', async t => {
  const { generate, request, id, api, workspace } = await fixture(t)
  const { id: versionId } = await generate()
  const writes = [1, 2].map(count => ({ versionId, revision: 0, values: { count } }))
  const responses = await Promise.all(writes.map(data => request('PUT', id + '/data', data)))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  const index = responses.findIndex(r => r.ok)
  const winner = writes[index]!
  const saved = { revision: 1, values: winner.values }
  assert.deepEqual(await responses[index]!.json(), saved)
  assert.deepEqual(await api('PUT', 'data', winner), saved)
  await api('PUT', 'data', writes[1 - index], 409)
  assert.deepEqual((await workspace()).data, saved)
})

test('history restores source while keeping the latest project data', async t => {
  const { generate, calls, api, workspace } = await fixture(t)
  const first = await generate()
  const original = (await workspace()).active
  const next = { ...result, files: { ...result.files, css: 'output { color: red }' } }
  const second = await generate({ ...build(first.id), instruction: '变红' }, next)
  assert.deepEqual(calls[1]?.current, result.files)
  assert.equal(calls[1]?.original, prompt)
  const state = await workspace()
  assert.deepEqual(state.active?.files, next.files)
  assert.deepEqual(state.jobs, [first, second])
  assert.deepEqual(state.versions.map(v => [v.id, v.number]), [[second.id, 2], [first.id, 1]])
  const path = 'versions/' + first.id
  assert.deepEqual(await api('GET', path), original)
  const write = { versionId: second.id, revision: 0, values: { count: 9 } }
  const data = await api('PUT', 'data', write)
  await api('POST', path + '/restore', { baseId: first.id }, 409)
  const restore = () => api('POST', path + '/restore', { baseId: second.id })
  const restored = await restore()
  assert.deepEqual(restored.active, original)
  assert.equal(restored.project.activeId, first.id)
  assert.deepEqual(restored.versions, state.versions)
  assert.deepEqual(restored.data, data)
  assert.deepEqual(await restore(), restored)
  await api('PUT', 'data', { ...write, revision: 1, values: {} }, 409)
  assert.deepEqual(await workspace(), restored)
})

test('a different workspace cannot inspect, stop or modify generation', async t => {
  const { request, id, submit, release, workspace } = await fixture(t)
  const input = build()
  const other = { cookie: 'atoms_workspace=' + 'b'.repeat(64) }
  async function denied(method: string, path: string, data?: unknown) {
    const response = await request(method, id + '/' + path, data, other)
    assert.equal(response.status, 404)
    assert.equal((await response.json()).code, 'NOT_FOUND')
  }
  await submit(input)
  await denied('GET', 'jobs/' + input.id)
  await denied('POST', 'jobs/' + input.id + '/stop', {})
  await denied('POST', 'jobs', input)
  assert.equal((await release(input.id)).status, 'complete')
  const before = await workspace()
  await denied('GET', 'workspace')
  await denied('GET', 'versions/' + input.id)
  await denied('POST', 'versions/' + input.id + '/restore', { baseId: input.id })
  await denied('PUT', 'data', { versionId: input.id, revision: 0, values: { count: 1 } })
  assert.deepEqual(await workspace(), before)
})

test('recovery expires a lost worker once and rejects late publication', async t => {
  const db = await isolated()
  t.after(() => db.drop())
  const { store } = db
  const id = randomUUID()
  const input = build()
  await store.create('owner', { id, prompt })
  const { job } = await store.submit('owner', id, input)
  assert.equal(await store.recover(job.createdAt), 0)
  const cutoff = job.createdAt + 1
  assert.equal(await store.recover(cutoff), 1)
  assert.equal(await store.recover(cutoff), 0)
  assert.equal(await store.heartbeat(job.id), false)
  assert.equal(await store.progress(job.id, 'checking'), false)
  const failed = await store.job('owner', id, job.id)
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.events.map(e => e.stage), ['accepted', 'failed'])
  assert.deepEqual(await store.finish('owner', id, job.id, { status: 'complete', result }), failed)
  assert.deepEqual(await store.submit('owner', id, input), { job: failed })
  assert.deepEqual((await store.workspace('owner', id)).versions, [])
  assert.ok((await store.submit('owner', id, build())).brief)
})

test('repeated provider start only records one progress event', async t => {
  const { generate } = await fixture(t, true)
  const completed = await generate()
  assert.equal(completed.status, 'complete')
  assert.deepEqual(completed.events.map(e => e.stage), ['accepted', 'generating', 'checking', 'complete'])
})

test('invalid jsonb and integer ranges are distinct from an optimistic write conflict', async t => {
  const { generate, api, request, id, workspace } = await fixture(t)
  const { id:versionId } = await generate()
  for (const v of ['\ud800', { nested:['\udfff'] }, { ['bad\0key']:2 }, { ['bad\udfff']:1 }]) {
    await api('PUT', 'data', { versionId, revision:0, values:{ value:v } }, 400)
  }
  await api('PUT', 'data', { versionId, revision:2147483648, values:{} }, 400)
  await api('PUT', 'data', { versionId, revision:2147483647, values:{} }, 409)
  assert.equal((await request('PATCH', id, { revision:2147483648, title:'测试' })).status, 400)
  const values = { literal:'\\u0000', emoji:'😄' }
  await api('PUT', 'data', { versionId, revision:0, values })
  assert.deepEqual((await workspace()).data.values, values)
})

function verificationInput(previousRunId: string | null = null): ReportInput {
  const observed = { result:'ok', overflow:false, step:0, wrote:false } as const
  return {
    runId:randomUUID(), previousRunId, checker:1,
    desktop:{ ...observed }, mobile:{ ...observed }, previous:null,
  }
}

test('writing a version report is idempotent and leaves project, jobs and records intact', async t => {
  const { generate, api, workspace, calls } = await fixture(t)
  const { id } = await generate()
  await api('PUT', 'data', { versionId:id, revision:0, values:{ count:7 } })
  const before = await workspace()
  assert.ok(before.active)
  assert.equal(before.active.verification, null)
  const path = 'versions/' + id + '/verification'
  const input = verificationInput()
  const reports: VerificationReport[] = await Promise.all(Array.from({ length:5 }, () => api('PUT', path, input)))
  const saved = reports[0]!
  assert.ok(Number.isSafeInteger(saved.at) && saved.at > 0)
  assert.deepEqual(saved, { ...input, at:saved.at })
  for (const report of reports) assert.deepEqual(report, saved)
  await api('PUT', path, { ...input, mobile:{ ...input.mobile, overflow:true } }, 409)
  const after = await workspace()
  assert.deepEqual(after, {
    ...before,
    active:{ ...before.active, verification:saved },
    versions:before.versions.map(v => ({ ...v, verification:saved })),
  })
  assert.deepEqual(await api('GET', 'versions/' + id), after.active)
  assert.equal(calls.length, 1)
})

test('concurrent checks have one winner and stale reports cannot replace it', async t => {
  const { generate, api, workspace, request, id } = await fixture(t)
  const v = await generate()
  const path = 'versions/' + v.id + '/verification'
  const first: VerificationReport = await api('PUT', path, verificationInput())
  const inputs = [verificationInput(first.runId), verificationInput(first.runId)]
  const responses = await Promise.all(inputs.map(input => request('PUT', id + '/' + path, input)))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  const i = responses.findIndex(r => r.ok)
  const winner: VerificationReport = await responses[i]!.json()
  assert.deepEqual(winner, { ...inputs[i]!, at:winner.at })
  assert.deepEqual(await api('PUT', path, inputs[i]!), winner)
  await api('PUT', path, inputs[1-i]!, 409)
  await api('PUT', path, verificationInput(), 409)
  await api('PUT', path, verificationInput(first.runId), 409)
  assert.deepEqual((await workspace()).active?.verification, winner)
})

test('reports reject raw content, malformed observations and foreign workspaces', async t => {
  const { generate, api, workspace, request, id } = await fixture(t)
  const v = await generate()
  const path = 'versions/' + v.id + '/verification'
  const input = verificationInput()
  const before = await workspace()
  for (const bad of [
    { ...input, at:123 }, { ...input, rawError:'private detail' }, { ...input, runId:'invalid' },
    { ...input, previousRunId:'invalid' }, { ...input, checker:2 }, { ...input, previous:undefined },
    { ...input, previous:input.desktop },
    { ...input, desktop:{ ...input.desktop, html:'<main>private</main>' } },
    { ...input, desktop:{ ...input.desktop, result:'unknown' } },
    { ...input, mobile:{ ...input.mobile, step:1 } }, { ...input, mobile:{ ...input.mobile, step:-1 } },
    { ...input, mobile:{ ...input.mobile, wrote:1 } }, { ...input, mobile:{ ...input.mobile, overflow:'false' } },
  ]) assert.equal((await api('PUT', path, bad, 400)).code, 'INVALID_REQUEST')
  const other = { cookie:'atoms_workspace=' + 'b'.repeat(64) }
  assert.equal((await request('PUT', id + '/' + path, input, other)).status, 404)
  await api('PUT', 'versions/' + randomUUID() + '/verification', input, 404)
  assert.deepEqual(await workspace(), before)
})

test('reports stay with each version when restoring older code', async t => {
  const { generate, api, workspace } = await fixture(t)
  const first = await generate()
  const report1 = await api('PUT', 'versions/' + first.id + '/verification', verificationInput())
  const second = await generate(build(first.id))
  const before = await workspace()
  assert.deepEqual(before.versions.map(v => v.verification), [null, report1])
  const retry = verificationInput()
  retry.mobile.overflow = true
  const report2 = await api('PUT', 'versions/' + second.id + '/verification', retry)
  const after = await workspace()
  assert.deepEqual(after.versions.map(v => v.verification), [report2, report1])
  assert.deepEqual(after.project, before.project)
  assert.deepEqual(after.jobs, before.jobs)
  const restored: Workspace = await api('POST', 'versions/' + first.id + '/restore', { baseId:second.id })
  assert.equal(restored.active?.id, first.id)
  assert.deepEqual(restored.active?.verification, report1)
  assert.deepEqual(restored.versions, after.versions)
  assert.deepEqual(restored.data, after.data)
})

test('verification must match the interaction steps attached to this and the base version', async t => {
  const { generate, api, workspace } = await fixture(t)
  const scenario = {
    name:'查看结果',
    steps:[{ action:'click' as const, selector:'button', value:'' }, { action:'contains' as const, selector:'output', value:'1' }],
  }
  const first = await generate(build(), { ...result, scenario })
  const a = verificationInput()
  await api('PUT', 'versions/' + first.id + '/verification', a, 400)
  const second = await generate(build(first.id))
  assert.deepEqual((await workspace()).active?.previousScenario, scenario)
  const path = 'versions/' + second.id + '/verification'
  await api('PUT', path, a, 400)
  a.previous = { ...a.desktop, step:2 }
  const saved = await api('PUT', path, a)
  assert.deepEqual(saved.previous, a.previous)
})

test('reopen checks require an eligible scenario, accept only outcomes and preserve existing reports', async t => {
  const { api, generate, workspace } = await fixture(t)
  const prior = await generate()
  const legacyPath = 'versions/' + prior.id + '/verification'
  const old = verificationInput()
  await api('PUT', legacyPath, { ...old, checker:2, reopen:'ok' }, 400)
  await api('PUT', legacyPath, old)
  const upgraded = { ...verificationInput(old.runId), checker:2, reopen:null }
  await api('PUT', legacyPath, upgraded)
  await api('PUT', legacyPath, verificationInput(upgraded.runId), 400)
  const scenario = {
    name:'保存记录', reopen:{ input:'#name', target:'output' },
    steps:[{action:'fill' as const, selector:'#name', value:'试填'},
      {action:'click' as const, selector:'button', value:''},
      {action:'contains' as const, selector:'output', value:'试填'}],
  }
  const current = await generate(build(prior.id), { ...result, scenario })
  const path = 'versions/' + current.id + '/verification'
  const ok = { result:'ok', overflow:false, step:3, wrote:true }
  const check = { ...verificationInput(), checker:2, reopen:'ok', desktop:ok, mobile:ok }
  for (const invalid of [null, undefined, {}, { values:{ n:'试填' } }, 'unknown']) {
    await api('PUT', path, { ...check, reopen:invalid }, 400)
  }
  await api('PUT', path, { ...check, checker:1, reopen:undefined }, 400)
  await api('PUT', path, { ...check, values:{n:'用户信息'} }, 400)
  const saved = await api('PUT', path, check)
  assert.deepEqual(await api('PUT', path, check),saved)
  await api('PUT', path, { ...check, reopen:'not-read' },409)
  const ws = await workspace()
  assert.deepEqual(ws.active?.verification,saved)
  assert.deepEqual(ws.data,{revision:0, values:{}})
})

test('use the exact saved-text assertion without replacing the sample in other labels', () => {
  const rule = {
    name:'记事', reopen:{input:'#field',target:'#list'}, steps:[
      {action:'fill' as const, selector:'#field', value:'A'},
      {action:'click' as const, selector:'#save', value:''},
      {action:'contains' as const, selector:'#flag', value:'Added'},
      {action:'contains' as const, selector:'#list', value:'A'},
      {action:'click' as const, selector:'#remove', value:''},
    ],
  }
  assert.deepEqual(trialSteps(rule,'T123')?.map(step => step.value),['T123','','Added','T123'])
  assert.equal(trialSteps({...rule,steps:rule.steps.slice(0,3)},'T123'),null)
  assert.equal(rule.steps[0]?.value,'A')
})
