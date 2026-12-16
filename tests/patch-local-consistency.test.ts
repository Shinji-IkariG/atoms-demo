import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'

const current = { html: '<textarea></textarea>', css: 'body{color:red}' + ' '.repeat(28000), js: 'const value = 1' }
const local: Blueprint = {
  goal: 'Edit text', steps: ['Type'], checks: ['Read text'], storage: 'None', limits: [], questions: [],
  architecture: { audience: 'Writer', modules: ['Editor'], flow: 'Type', recovery: 'Retry', ai: null },
}
const enabled = { ...local, architecture: { ...local.architecture!, ai: { purpose: 'Rewrite', input: 'Text', output: 'Draft' } } }
const enable = 'Enable AI rewriting again'

async function capture(previousBlueprint: AgentBrief['previousBlueprint'], instruction: string, plan?: string) {
  const original = 'Rewrite text with AI'
  const brief: AgentBrief = { kind: 'build', current, original, previousBlueprint, instruction, plan }
  const prompts = new Map<string, string>()
  const stop = new Error('Captured repair')
  await assert.rejects(createProduct(brief, async (text, _schema, _effort, phase) => {
    prompts.set(phase, text)
    if (phase === 'repair') throw stop
    // A syntax error sends the candidate directly to repair.
    return JSON.stringify({
      title: 'Editor', notes: 'Updated', scenario: null, blueprint: local,
      patch: { edits: [{ file: 'js', find: '1', replace: '(' }] },
    })
  }, new AbortController().signal))
  assert.deepEqual([...prompts.keys()], ['compose', 'repair'])
  return [...prompts].map(([phase, text]) => {
    const split = text.lastIndexOf('\n')
    const input = JSON.parse(text.slice(split + 1))
    assert.deepEqual(input.previousBlueprint, previousBlueprint)
    assert.equal(phase === 'compose' ? input.projectGoal : input.original, original)
    assert.equal(phase === 'compose' ? input.request : input.instruction, instruction)
    assert.equal(phase === 'compose' ? input.approvedPlan : input.plan, plan)
    return text.slice(0, split)
  })
}

test('large edits and repairs keep local scope unless explicitly reopened', async () => {
  for (const [request, plan] of [['Change color'], ['调整布局', '调整间距'], [enable], ['Change color', enable]] as const) {
    for (const rules of await capture(local, request, plan)) {
      assert.match(rules, /previousBlueprint\.architecture\.ai=null takes precedence over (projectGoal|original)/)
      assert.match(rules, /Keep ai=null and omit appAI calls unless the current (request or approvedPlan|instruction or plan) explicitly requires runtime AI/)
      assert.match(rules, /window\.appAI\.generate/)
    }
  }
})

test('manual veto wins and existing AI otherwise remains authorized', async () => {
  for (const previous of [local, enabled]) {
    for (const rules of await capture(previous, enable, enable + '\n' + manualOnlyNote)) {
      assert.match(rules, /Remove all appAI calls/)
      assert.doesNotMatch(rules, /unless the current|window\.appAI\.generate/)
    }
  }
  for (const previous of [enabled, undefined]) {
    for (const rules of await capture(previous, 'Change color')) {
      assert.doesNotMatch(rules, /Keep ai=null|Remove all appAI calls/)
      assert.match(rules, /window\.appAI\.generate/)
    }
  }
})
