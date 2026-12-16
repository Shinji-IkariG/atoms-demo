import assert from 'node:assert/strict'
import test from 'node:test'
import { criticPrompt } from '../bridge/product-critic.ts'
import { promptFor } from '../bridge/prompt.ts'
import type { AgentBrief } from '../shared/contracts.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'

const request = 'Use AI to write a draft from notes.'
const existing = { html: '<textarea></textarea>', css: '', js: 'await window.appAI.generate({instruction,input})' }

function rules(brief: AgentBrief) {
  return [
    promptFor(brief).split('Here is the complete input as JSON:')[0]!,
    criticPrompt(brief, { files: existing }, {}).split('\n{"brief":')[0]!,
  ] as const
}

test('final local decision supersedes requested AI and existing appAI in generation and review', () => {
  for (const current of [null, existing]) {
    const brief: AgentBrief = { kind: 'build', original: request, instruction: request, current,
      plan: request + '\n' + manualOnlyNote }
    for (const rule of rules(brief)) {
      assert.match(rule, /blueprint\.architecture\.ai=null/)
      assert.match(rule, /Remove all appAI calls/)
      assert.match(rule, /local form for manual writing and editing/)
      assert.match(rule, /Never simulate or claim a model call/)
      assert.doesNotMatch(rule, /require runtime AI|For fresh AI work|window\.appAI\.generate/)
    }
  }
})

test('only an exact newline-delimited final plan line changes AI guidance', () => {
  for (const plan of [
    undefined, manualOnlyNote, '标题：' + manualOnlyNote, request + '\n“' + manualOnlyNote + '”',
    request + '\n' + manualOnlyNote + '\n继续编辑', request + '\n' + manualOnlyNote + ' ',
    request + '\n' + manualOnlyNote + '\n', '描述如何用本地表单手写草稿',
  ]) {
    const [build, review] = rules({ kind: 'build', original: request,
      instruction: request + '\n' + manualOnlyNote, current: existing, plan })
    assert.match(build, /require runtime AI/)
    assert.match(review, /For fresh AI work/)
    assert.doesNotMatch(build + review, /Remove all appAI calls/)
  }
})
