import assert from 'node:assert/strict'
import test from 'node:test'
import { studioScenario } from '../bridge/studio/witness.ts'
import { scenario } from '../shared/checks.ts'
import { reopenPlan, trialSteps } from '../shared/reopen.ts'

test('保存后检查当前客户，重开后检查当前选中的客户', () => {
  const rule = studioScenario()
  assert.deepEqual(scenario.parse(rule), rule)
  assert.deepEqual(reopenPlan(rule), { entry: 1, check: 3, target: '#active-brand-name' })
  const sample = rule.steps[1]!.value
  assert.ok(sample.trim())
  assert.equal(rule.steps[3]!.value, sample)
  assert.equal(rule.steps.length,8)
  assert.equal(rule.steps[5]!.value,rule.steps[7]!.value)
  assert.equal(rule.steps[7]!.selector,'#library-title')
})

test('重开试写用新名称同时替换输入和保存断言，保留原场景', () => {
  const rule = studioScenario()
  const original = structuredClone(rule)
  const marker = '试写客户云杉'
  assert.notEqual(rule.steps[1]!.value, marker)
  assert.deepEqual(trialSteps(rule, marker), [
    { action: 'click', selector: '#start-brand', value: '' },
    { action: 'fill', selector: '#brand-name', value: marker },
    { action: 'click', selector: '#brand-save', value: '' },
    { action: 'contains', selector: '#active-brand-name', value: marker },
  ])
  assert.deepEqual(rule, original)
})
