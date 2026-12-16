import assert from 'node:assert/strict'
import test from 'node:test'
import { reflectOnPlan } from '../bridge/plan-reflection.ts'
import { promptFor } from '../bridge/prompt.ts'
import { productPrompt } from '../bridge/service-guide.ts'

const brief = { kind: 'plan', original: '摘要', instruction: '每次自动生成摘要', current: null } as const

test('service distinguishes build-time AI from runtime requirements and manual work', () => {
  const guide = productPrompt('service', '')
  assert.ok(guide.length <= 512)
  assert.match(guide, /cannot call online AI/)
  assert.match(guide, /blueprint\.architecture\.ai=null/)
  assert.match(guide, /Never use window\.appAI or fake success/)
  assert.match(guide, /ask in blueprint\.questions before building.*manual alternative or switch to local mode/)
  assert.match(guide, /Build manual workflows.*accepted alternatives/)
})

test('only service adds a fixed prefix and preserves structured prompt data', () => {
  const prefix = productPrompt('service', '')
  const review = reflectOnPlan(brief, null)
  for (const prompt of [promptFor(brief), review,
    promptFor({ ...brief, kind: 'build', instruction: '手工编辑摘要' })]) {
    assert.equal(productPrompt('local', prompt), prompt)
    assert.equal(productPrompt('service', prompt), prefix + prompt)
  }
  assert.deepEqual(JSON.parse(productPrompt('service', review).split('\n').at(-1)!),
    { brief, draft: null })
})
