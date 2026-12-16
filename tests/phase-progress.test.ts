import assert from 'node:assert/strict'
import test from 'node:test'
import { createRunner } from '../server/runner.ts'
import { readGeneration } from '../server/provider.ts'

const brief = { kind: 'build', instruction: '整理稿件', original: '整理稿件', current: null } as const
const started = { type: 'started' }
const phase = (phase: unknown) => ({ type: 'phase', phase })
const result = { title: '稿件', notes: '已整理', files: { html: '<main></main>', css: '', js: '' } }
const end = { type: 'result', result }

async function* stream(messages: unknown[]) {
  const data = messages.map(message => JSON.stringify(message) + '\n').join('')
  for (let i = 0; i < data.length; i += 41) yield data.slice(i, i + 41)
}

test('preserves started and a second review after repair across fragmented lines', async () => {
  const calls: (string | undefined)[] = []
  const phases = ['discovery', 'design', 'compose', 'review', 'review', 'repair', 'repair', 'review']
  const output = await readGeneration(stream([started, ...phases.map(phase), end, phase('compose')]), brief,
    async value => { calls.push(value) })
  assert.deepEqual(output, result)
  assert.deepEqual(calls, [undefined, 'discovery', 'design', 'compose', 'review', 'repair', 'review'])
})

test('legacy streams retain the zero-argument callback', async () => {
  const calls: unknown[][] = []
  await readGeneration(stream([started, end]), brief, async (...args) => { calls.push(args) })
  assert.deepEqual(calls, [[]])
})

test('invalid phases fail before reaching progress', async () => {
  for (const value of [undefined, null, 1, ['repair'], 'Review', 'unknown']) {
    await assert.rejects(readGeneration(stream([phase(value), end]), brief, async () => assert.fail()), /生成响应格式/)
  }
})

test('runner forwards phases and stops progress when the job is no longer running', async () => {
  const input = { id: 'job', kind: brief.kind, instruction: brief.instruction, baseId: null }
  const job = { ...input, status: 'running' as const, plan: null, selection: null, events: [], notes: '', createdAt: 0 }
  const calls: unknown[][] = []
  const finished = Promise.withResolvers<void>()
  const runner = createRunner({
    submit: async () => ({ job, brief }),
    heartbeat: async () => true,
    progress: async (id, stage, value) => {
      calls.push([id, stage, value])
      return value !== 'repair'
    },
    finish: async () => {
      finished.resolve()
      return { ...job, status: 'stopped' }
    },
  }, {
    mode: 'local', ready: async () => true,
    generate: (request, _signal, callback) => readGeneration(
      stream([started, phase('review'), phase('repair'), phase('review'), end]), request, callback),
  })
  await runner.start('owner', 'project', input)
  await finished.promise
  await runner.close()
  assert.deepEqual(calls, [
    ['job', 'generating', undefined], ['job', 'generating', 'review'], ['job', 'generating', 'repair'],
  ])
})
