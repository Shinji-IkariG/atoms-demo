import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'

const current = { html: '<textarea></textarea>', css: '', js: '' }
const ai = { purpose: 'Rewrite', input: 'Text', output: 'Draft' }
const local: Blueprint = {
  goal: 'Edit text', steps: ['Type'], checks: ['Read text'], storage: 'None', limits: [], questions: [],
  architecture: { audience: 'Writer', modules: ['Editor'], flow: 'Type', recovery: 'Retry', ai: null },
}
const enabled = { ...local, architecture: { ...local.architecture!, ai } }

async function capture(brief: AgentBrief) {
  const stop = new Error('Captured generation prompt')
  let prompt = ''
  await assert.rejects(createProduct(brief, async (text, _schema, _effort, phase) => {
    assert.equal(phase, brief.kind === 'plan' ? 'discovery' : 'compose')
    prompt = text
    throw stop
  }, new AbortController().signal), error => error === stop)
  const [rules, input] = prompt.split('Here is the complete input as JSON:\n')
  const context = JSON.parse(input!)
  assert.equal(context.projectGoal, brief.original)
  assert.equal(context.request, brief.instruction)
  assert.equal(context.approvedPlan, brief.plan)
  return rules!
}

const priority = /previousBlueprint\.architecture\.ai=null takes precedence over projectGoal/
for (const [original, disable, color, field, enable] of [
  ['用 AI 改写文字', '改为手写', '背景改为蓝色', '增加手填备注', '重新启用 AI 改写'],
  ['Rewrite text with AI', 'Switch to manual entry', 'Use a blue background', 'Add a manual note field', 'Enable AI rewriting again'],
] as const) {
  test('manual approval followed by two local edits and explicit opt-in: ' + original, async () => {
    const first = await capture({ kind: 'build', original, instruction: disable, current,
      previousBlueprint: enabled, plan: disable + '\n' + manualOnlyNote })
    assert.match(first, /Remove all appAI calls/)
    assert.doesNotMatch(first, /window\.appAI\.generate/)

    for (const kind of ['plan', 'build'] as const) {
      for (const [instruction, plan] of [[color, undefined], [field, undefined], [enable, undefined], [color, enable]] as const) {
        const rules = await capture({ kind, original, current, previousBlueprint: local, instruction, plan })
        assert.match(rules, priority)
        assert.match(rules, /Keep ai=null and omit appAI calls unless the current request or approvedPlan explicitly requires runtime AI/)
        assert.doesNotMatch(rules, /Remove all appAI calls/)
        if (kind === 'build') assert.match(rules, /window\.appAI\.generate/)
      }
      for (const previousBlueprint of [enabled, undefined, { ...local, architecture: undefined }]) {
        const rules = await capture({ kind, original, current, previousBlueprint, instruction: color })
        assert.doesNotMatch(rules, priority)
        assert.match(rules, /require runtime AI/i)
      }
    }
  })
}
