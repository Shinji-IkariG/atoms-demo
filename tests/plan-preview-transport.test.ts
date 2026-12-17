import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { readGeneration } from '../server/provider.ts'
import { createRunner } from '../server/runner.ts'
import { isolated } from './support/db.ts'

const brief = { kind: 'plan', instruction: '整理稿件', original: '整理稿件', current: null } as const
const draft = { goal: '编辑', modules: ['正文'] }
const design = { type: 'phase', phase: 'design', planPreview: draft }
const result = { title: '稿件', notes: '已整理' }
const end = { type: 'result', result }
async function* stream(...messages: unknown[]) {
  const data = messages.map(message => JSON.stringify(message) + '\n').join('')
  for (let i = 0; i < data.length; i += 17) yield data.slice(i, i + 17)
}

test('only strict plan design messages forward a normalized draft once', async () => {
  const calls: unknown[][] = []
  const collect = async (...args: unknown[]) => { calls.push(args) }
  await readGeneration(stream({ type: 'started' }, { ...design, phase: 'discovery' },
    { ...design, planPreview: { ...draft, goal: ' 编辑 ' } }, design, end, design), brief, collect)
  assert.deepEqual(calls, [[], ['discovery'], ['design', draft]])
  const invalid = [undefined, null, {}, { ...draft, goal: 'a'.repeat(181) }, { ...draft, modules: [] },
    { ...draft, modules: ['a'.repeat(141)] }, { ...draft, goal: '\0' }, { ...draft, extra: true }]
  for (const message of [...invalid.map(planPreview => ({ ...design, planPreview })), { ...design, extra: true }]) {
    assert.deepEqual(await readGeneration(stream(message, design, end), brief, collect), result)
    assert.deepEqual(calls.pop(), ['design'])
  }
  await readGeneration(stream(design, { type: 'result', result: { ...result, files: { html: '<main/>', css: '', js: '' } } }),
    { ...brief, kind: 'build' }, collect)
  assert.deepEqual(calls.pop(), ['design'])
})

test('runner exposes one live preview in job and workspace and drops it on stop', async t => {
  const db = await isolated()
  const { store } = db
  const key = [randomUUID(), randomUUID()] as const
  const input = { id: randomUUID(), kind: brief.kind, instruction: brief.instruction, baseId: null }
  const ready = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let calls = 0
  const runner = createRunner(store, {
    mode: 'local', ready: async () => true,
    async generate(request, _signal, started) {
      calls++
      const output = await readGeneration(stream(design, design, end), request, started)
      ready.resolve()
      await release.promise
      return output
    },
  })
  t.after(async () => { release.resolve(); await runner.close(); await db.drop() })
  await store.create(key[0], { id: key[1], prompt: brief.original })
  await runner.start(...key, input)
  await ready.promise
  const live = await runner.start(...key, input)
  assert.equal(calls, 1)
  assert.deepEqual(live.events.map(e => e.planPreview), [undefined, draft])
  assert.deepEqual((await store.workspace(...key)).jobs[0]?.events, live.events)
  const stopped = await runner.stop(...key, input.id)
  assert.equal(stopped.status, 'stopped')
  assert.ok(stopped.events.every(e => !e.planPreview))
  assert.equal(await store.progress(input.id, 'generating', 'design', draft), false)
  release.resolve()
  await runner.close()
  assert.deepEqual(await store.job(...key, input.id), stopped)
  assert.deepEqual((await store.workspace(...key)).versions, [])
})

test('database validates kind, stage and draft, preserves deduplication and clears recovered jobs', async t => {
  const db = await isolated()
  t.after(() => db.drop())
  const { store } = db
  const key = [randomUUID(), randomUUID()] as const
  await store.create(key[0], { id: key[1], prompt: brief.original })
  for (const kind of ['build', 'plan'] as const) {
    const id = randomUUID()
    await store.submit(...key, { id, kind, instruction: brief.instruction, baseId: null })
    const extra = { ...draft, other: 'discard' }
    await store.progress(id, 'generating', 'design', extra)
    await store.progress(id, 'generating', 'review', draft)
    await store.progress(id, 'generating', 'design', draft)
    await store.progress(id, 'generating', 'design', draft)
    await store.progress(id, 'checking', 'design', draft)
    await store.progress(id, 'generating', 'design', draft)
    const live = await store.job(...key, id)
    assert.deepEqual(live.events.map(e => e.planPreview), [undefined, undefined, undefined,
      kind === 'plan' ? draft : undefined, undefined])
    await store.recover(Date.now() + 1000)
    const failed = await store.job(...key, id)
    assert.equal(failed.status, 'failed')
    assert.ok(failed.events.every(e => !e.planPreview))
  }
})

test('completion keeps the final plan and ordered phases without persisting a draft or version', async t => {
  const db = await isolated()
  t.after(() => db.drop())
  const { store } = db
  const key = [randomUUID(), randomUUID()] as const
  const id = randomUUID()
  await store.create(key[0], { id: key[1], prompt: brief.original })
  await store.submit(...key, { id, kind: 'plan', instruction: brief.instruction, baseId: null })
  await store.progress(id, 'generating', 'design', draft)
  await store.progress(id, 'checking')
  const blueprint = { goal: '校对', steps: ['检查'], storage: '本地', checks: ['保存'], limits: [], questions: [] }
  const done = await store.finish(...key, id, { status: 'complete', result: { ...result, blueprint } })
  assert.deepEqual(done.blueprint, blueprint)
  assert.deepEqual(done.events.map(e => e.stage), ['accepted', 'generating', 'checking', 'complete'])
  assert.equal(done.events[1]?.phase, 'design')
  assert.ok(done.events.every(e => !('planPreview' in e)))
  assert.deepEqual((await store.workspace(...key)).versions, [])
})
