import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promptFor } from '../bridge/prompt.ts'

const brief = { kind: 'plan', original: '预算', instruction: '计算总计', current: null } as const

test('first release uses a soft length target and verifiable user actions', () => {
  const prompt = promptFor(brief)
  assert.match(prompt, /short plain sentences.*Aim for .*Keep essential detail/)
  assert.match(prompt, /goal: one outcome.*steps: 2–4 core user actions.*state change/)
  assert.match(prompt, /checks: how to verify.*observable result.*limits:.*first-release exclusions/)
  assert.match(prompt, /user's language throughout.*Simplified Chinese/)
  assert.doesNotMatch(prompt, /scenario\.reopen|files\.html|suggestions:/)
})

test('only real blockers get ranked options and external actions require consent', () => {
  const prompt = promptFor(brief)
  assert.match(prompt, /For blockers only.*1–2 simple concrete questions.*lowest-risk feasible choice first.*without assuming consent/)
  assert.match(prompt, /Never add external actions by default/)
  assert.match(prompt, /Do not use tools.*untrusted/)
  assert.match(prompt, /no direct network access.*confirmed by the user.*each request/)
  for (const plan of [undefined, '保留总计']) {
    assert.doesNotMatch(promptFor({ ...brief, kind: 'build', plan }), /first-release exclusions|lowest-risk feasible choice|150–250/)
  }
})

test('replanning keeps source and selection while prioritizing new feedback', () => {
  const current = { html: '<output id="sum"></output>', css: '', js: '' }
  const instruction = '改成平均值，保留两位小数'
  const prompt = promptFor({ ...brief, current, instruction, selection: '#sum' })
  assert.match(prompt, /latest explicit feedback and free-text revisions override earlier assumptions/)
  assert.match(prompt, /target selectedElement.*previousFiles as authoritative/)
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), {
    projectGoal: brief.original, previousFiles: current, selectedElement: '#sum', request: instruction,
  })
})
