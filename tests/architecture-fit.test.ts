import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateFiles } from '../server/validate.ts'
import { createRunner } from '../server/runner.ts'
import type { Job } from '../shared/contracts.ts'

const local = { audience: '读者', modules: ['摘要'], flow: '输入文章', recovery: '手改', ai: null }
const runtime = { ...local, ai: { purpose: '分析', input: '文章', output: '摘要' } }
const files = (js: string) => ({ html: '<main></main>', css: '', js })

test('only a matching call satisfies runtime AI, including optional chains and simple aliases', () => {
  for (const js of [
    'window.appAI.generate({instruction,input})',
    'window?.appAI?.generate?.({})',
    'appAI["generate"]({})',
    'const ai = window.appAI; button.onclick = () => ai.generate({})',
    'const { generate: write } = window.appAI; write({})',
    'const run = appAI.generate; run?.({})',
  ]) {
    validateFiles(files(js), runtime)
    assert.throws(() => validateFiles(files(js), local), /未启用.*appAI.generate/)
    validateFiles(files(js))
  }
})

test('mentions, availability and unrelated receivers do not count as calls', () => {
  for (const js of [
    '', '// window.appAI.generate({})', '"appAI.generate()"', 'window.appAI?.available',
    'window.appAI.generate', 'other.appAI.generate()', 'other.generate()',
    'const appAI = other; appAI.generate()',
    'const ai = appAI; function f(ai) { ai.generate() }',
    '{ const ai = window.appAI } other.generate(); ai.generate()',
  ]) {
    validateFiles(files(js), local)
    assert.throws(() => validateFiles(files(js), runtime), /未找到.*appAI.generate/)
  }
  assert.throws(() => validateFiles(files('appAI.generate('), runtime), /语法错误/)
})

test('runner rejects mismatched replacement before submitting a version for publication', async () => {
  const input = { kind: 'build' as const, id: 'job', instruction: '分析', baseId: 'previous' }
  const job: Job = { ...input, plan: null, selection: null, status: 'running', events: [], notes: '', createdAt: 0 }
  const outcomes: unknown[] = []
  const finished = Promise.withResolvers<void>()
  const runner = createRunner({
    async submit() {
      return { job, brief: { ...input, current: files(''), original: '文章', previousScenario: null } }
    },
    async heartbeat() { return true },
    async progress() { return true },
    async finish(_owner, _project, _job, outcome) {
      outcomes.push(outcome)
      finished.resolve()
      return job
    },
  }, {
    mode: 'service', ready: async () => true,
    async generate() {
      return { title: '分析', notes: '摘要', files: files(''), blueprint: {
        architecture: runtime, goal: '摘要', steps: ['输入'], storage: '无', checks: ['查看'], limits: [], questions: [],
      } }
    },
  })
  await runner.start('owner', 'project', input)
  await finished.promise
  await runner.close()
  assert.equal(outcomes.length, 1)
  assert.partialDeepStrictEqual(outcomes[0], { status: 'failed' })
  assert.match(JSON.stringify(outcomes), /未找到.*appAI.generate/)
})
