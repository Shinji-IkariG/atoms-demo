import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import { schemaFor } from '../bridge/prompt.ts'
import type { AgentBrief } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { incompleteDesign } from '../shared/review-notice.ts'

function request(instruction: string): AgentBrief {
  return { kind: 'plan', original: instruction, instruction, current: null }
}

const brief = request('单页将数量从甲移到乙')
function proposal(modules = ['移交'], questions: {question: string, choices: string[]}[] = []) {
  return { title: '数量移交', notes: '请核对方案', blueprint: {
    goal: brief.instruction, steps: ['选择两项', '输入数量', '确认移交'], storage: '按编号保存数量',
    checks: ['核对甲', '核对乙'], limits: [], questions,
    architecture: { audience: '使用者', modules, flow: '选择后确认', ai: null, recovery: '保留输入' },
  } }
}

test('linked reviews even a structurally complete draft and keeps routing private', async () => {
  for (const draft of [proposal(), proposal(['选择', '移交', '核对'])]) {
    const calls: string[] = []
    const revised = proposal()
    revised.blueprint.checks = ['移交一份后甲从二变一，乙从零变一', '重复确认两边均仍为一']
    const result = await designProduct(brief, async (prompt, schema, effort, phase) => {
      calls.push(phase + '/' + effort)
      const base = schemaFor('plan')
      if (phase === 'discovery') {
        assert.deepEqual(schema, { ...base, required: [...base.required, 'shape'],
          properties: { ...base.properties, shape: { type: 'string', enum: ['focused', 'linked', 'platform'] } } })
        assert.match(prompt, /linked.*independent record, balance, occupancy or queue.*single page/)
        assert.match(prompt, /focused.*single-record.*filtering.*styling.*read-only/)
        return JSON.stringify({ ...draft, shape: 'linked' })
      }
      assert.deepEqual(schema, base)
      assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), { brief, draft })
      const rules = prompt.slice(0, prompt.lastIndexOf('\n') + 1)
      assert.ok(rules.length <= 3400)
      assert.match(rules, /One module.*before\/after values for both sides.*failed action leaves both unchanged.*exactly once.*retry.*manual correction/)
      return JSON.stringify(revised)
    })
    assert.deepEqual(calls, ['discovery/low', 'design/medium'])
    assert.deepEqual(result, revised)
  }
})

test('focused stays cheap and platform retains structural review', async () => {
  for (const [shape, modules, expected] of [
    ['focused', ['列表'], ['discovery']],
    ['platform', ['列表'], ['discovery', 'design']],
    ['platform', ['选择', '移交', '核对'], ['discovery']],
  ] as const) {
    const calls: string[] = []
    const draft = proposal([...modules])
    const result = await designProduct(request('调整列表颜色'), async (_, __, ___, phase) => {
      calls.push(phase)
      return JSON.stringify(phase === 'discovery' ? { ...draft, shape } : draft)
    })
    assert.deepEqual(calls, expected)
    assert.deepEqual(result, draft)
  }
})

test('linked review cannot decide a pending choice', async () => {
  const draft = proposal(undefined, [{ question: '数量不足时如何处理？', choices: ['拒绝移交', '仅移交剩余数量'] }])
  const calls: string[] = []
  const result = await designProduct(brief, async (_, __, ___, phase) => {
    calls.push(phase)
    return JSON.stringify(phase === 'discovery' ? { ...draft, shape: 'linked' } : proposal())
  })
  assert.deepEqual(calls, ['discovery', 'design'])
  assert.deepEqual(result, draft)
})

test('linked uses the optional review budget and preserves the draft on exhaustion', async () => {
  let now = 0
  const budget = generationBudget(new AbortController().signal, () => now)
  const draft = proposal()
  const executed: string[] = []
  const result = await designProduct(brief, (_, __, ___, phase) => budget.run(phase, async () => {
    executed.push(phase)
    now = JOB_TIMEOUT - 25_000
    return JSON.stringify({ ...draft, shape: 'linked' })
  }))
  assert.deepEqual(executed, ['discovery'])
  assert.deepEqual(result, { ...draft, notes: incompleteDesign + ' ' + draft.notes })
})

test('unknown routing values fail discovery', async () => {
  await assert.rejects(designProduct(brief, async () => JSON.stringify({ ...proposal(), shape: 'other' })),
    /Invalid planning response/)
})
