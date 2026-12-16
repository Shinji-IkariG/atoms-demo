import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import { MAX_AI_INPUT, MAX_AI_INSTRUCTION, MAX_AI_OUTPUT } from '../shared/limits.ts'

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
  assert.match(prompt, /Reflect explicit answers in the final scope without asking again/)
  assert.match(prompt, /still-relevant unanswered questions open in blueprint.questions.*Never treat silence or a suggested option as consent/)
  assert.match(prompt, /Drop questions and requirements outside the revised scope/)
  assert.match(prompt, /target selectedElement.*previousFiles as authoritative/)
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), {
    projectGoal: brief.original, previousFiles: current, selectedElement: '#sum', request: instruction,
  })
})

test('planning checks per-request capacity without adding routine questions', () => {
  const instruction = '一次发 8000 字给 AI 分析'
  const prompt = promptFor({ ...brief, instruction })
  assert.ok(prompt.includes(
    `runtime AI limits per request (UTF-16 units): visible input ${MAX_AI_INPUT}, task instruction ${MAX_AI_INSTRUCTION}, output ${MAX_AI_OUTPUT}`,
  ))
  assert.match(prompt, /clear capacity conflict.*ask before changing scope.*confirmed chunks.*smaller scope.*manual entry/)
  assert.match(prompt, /Never promise the oversized operation or silently truncate/)
  assert.match(promptFor(brief), /omit these numbers and ask no capacity questions/)
  for (const plan of [undefined, '手动输入分析结果']) {
    assert.doesNotMatch(promptFor({ ...brief, kind: 'build', instruction, plan }), /capacity conflict|capacity questions/)
  }
})
