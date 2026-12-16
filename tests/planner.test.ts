import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeDecision } from '../bridge/decision.ts'
import { promptFor, schemaFor } from '../bridge/prompt.ts'

const input = { kind: 'build', original: '预算', instruction: '计算总计', current: null } as const
const blueprint = {
  architecture: {
    audience: '家庭成员', modules: ['金额录入', '预算汇总'], flow: '录入两笔金额后显示合计',
    ai: null, recovery: '保留输入并提示修正金额',
  },
  goal: '汇总预算', steps: ['填写两笔预算'], storage: '临时', checks: ['总计等于两笔之和'],
  limits: [], questions: [],
}
const plan = { title: '预算', notes: '输入预算查看总计', blueprint }
const question = { question: '如何分享？', choices: ['本机轮流查看', '手动复制摘要'] }
const proposal = { ...plan, blueprint: { ...blueprint, questions: [question] } }
const pause = { ...proposal, files: null, scenario: null, suggestions: [] }
const files = { html: '<output id="total"></output>', css: '', js: '' }
const build = {
  ...plan, files, suggestions: [],
  scenario: {
    name: '汇总', reopen: { input: '', target: '' },
    steps: [
      { action: 'fill', selector: '#first', value: '12' },
      { action: 'fill', selector: '#second', value: '17' },
      { action: 'contains', selector: '#total', value: '29' },
    ],
  },
}

test('strict object roots and bounded editable questions', () => {
  for (const kind of ['build', 'plan'] as const) {
    const schema = schemaFor(kind)
    assert.equal(schema.type, 'object')
    assert.equal('anyOf' in schema, false)
    assert.equal(schema.additionalProperties, false)
    assert.deepEqual(schema.required, Object.keys(schema.properties))
    const intent = JSON.parse(JSON.stringify(schema.properties.blueprint))
    assert.equal(intent.additionalProperties, false)
    assert.deepEqual(intent.required, Object.keys(intent.properties))
    assert.equal(schema.required[0], 'blueprint')
    assert.equal(intent.required[0], 'questions')
    const architecture = intent.properties.architecture
    assert.ok(intent.required.includes('architecture'))
    assert.deepEqual(architecture.required, ['audience', 'modules', 'flow', 'ai', 'recovery'])
    assert.equal(architecture.additionalProperties, false)
    const [ai, empty] = architecture.properties.ai.anyOf
    assert.equal(empty.type, 'null')
    assert.equal(ai.additionalProperties, false)
    assert.deepEqual(ai.required, ['purpose', 'input', 'output'])
    assert.equal(intent.properties.questions.maxItems, 2)
    assert.equal(intent.properties.questions.items.additionalProperties, false)
  }
})

test('decide whether to clarify before proposing features in either mode', () => {
  for (const kind of ['build', 'plan'] as const) {
    const prompt = promptFor({ ...input, kind })
    assert.match(prompt, /Decide blueprint.questions first.*before assuming a solution/)
    assert.match(prompt, /personal or group problem.*main action unspecified.*at least two clearly different workflows/)
    assert.match(prompt, /critical rule unresolved/)
    assert.match(prompt, /agreement on a local substitute/)
    assert.match(prompt, /explicitly delegates the decision.*questions \[\]/)
    assert.match(prompt, /write no code/)
  }
  const confirmed = promptFor({ ...input, plan: '按确认的规则实现' })
  assert.doesNotMatch(confirmed, /ask only when|When questions are necessary/)
  assert.match(confirmed, /trusted user gesture/)
})

test('questions-first SDK output normalizes to the same clarification', () => {
  const { blueprint: { questions, ...details }, ...fields } = pause
  const output = { blueprint: { questions, ...details }, ...fields }
  assert.deepEqual(normalizeDecision(input, JSON.stringify(output)), { ...proposal, clarify: true })
})

test('plan, pause and direct build produce separate wire shapes', () => {
  for (const value of [plan, proposal])
    assert.deepEqual(normalizeDecision({ ...input, kind: 'plan' }, JSON.stringify(value)), value)
  assert.deepEqual(normalizeDecision(input, JSON.stringify(pause)), { ...proposal, clarify: true })
  for (const brief of [input, { ...input, plan: '只在本机使用' }])
    assert.deepEqual(normalizeDecision(brief, JSON.stringify(build)), build)
})

test('invalid or mixed decisions fail without exposing model text', () => {
  const error = { message: 'Invalid model response' }
  assert.throws(() => normalizeDecision(input, '429 unauthorized'), error)
  assert.throws(() => normalizeDecision({ ...input, plan: '本机' }, JSON.stringify(pause)), error)
  assert.throws(() => normalizeDecision({ ...input, kind: 'plan' }, JSON.stringify(build)), error)
  for (const value of [
    { ...pause, blueprint }, { ...pause, scenario: build.scenario }, { ...pause, suggestions: [{}] },
    { ...build, blueprint: proposal.blueprint }, { ...build, blueprint: null },
    { ...pause, scenario: {} }, { ...pause, files }, { ...build, clarify: true },
    { ...pause, blueprint: { ...blueprint, questions: [{ ...question, choices: ['a', ' a'] }] } },
  ]) assert.throws(() => normalizeDecision(input, JSON.stringify(value)), error)
})

test('invalid checks degrade only the scenario on a valid build', () => {
  const check = build.scenario
  for (const scenario of [
    null, {}, { ...check, steps: [] }, { ...check, steps: check.steps.slice(0, 2) },
    { ...check, steps: [...check.steps, { action: 'contains', selector: '#total', value: ' ' }] },
  ]) {
    const output = JSON.stringify({ ...build, scenario })
    assert.deepEqual(normalizeDecision(input, output), { ...build, scenario: null })
  }
  assert.throws(() => normalizeDecision({ ...input, kind: 'plan' },
    JSON.stringify({ ...plan, scenario: {} })), { message: 'Invalid model response' })
})

test('runtime distinguishes an input echo from restoring the same value', () => {
  const fill = build.scenario.steps[0]
  const restored = { ...fill, action: 'value' }
  for (const steps of [
    [fill, restored],
    [fill, { action: 'click', selector: '#clear', value: '' },
      { ...restored, value: '' }, { action: 'click', selector: '#undo', value: '' }, restored],
  ]) {
    const value = { ...build, scenario: { ...build.scenario, steps } }
    assert.deepEqual(normalizeDecision(input, JSON.stringify(value)), value)
  }
})

test('edits use current intent, approved changes and independent results', () => {
  const prompt = promptFor({ ...input, current: files, previousBlueprint: blueprint, plan: '改算平均值' })
  assert.match(prompt, /never ask again/)
  assert.match(prompt, /independently computed total/)
  assert.match(prompt, /persistent keys/)
  const context = JSON.parse(prompt.split('\n').at(-1)!)
  assert.deepEqual(context.previousBlueprint, blueprint)
  assert.equal(context.approvedPlan, '改算平均值')
  assert.doesNotMatch(promptFor({ ...input, current: files, previousBlueprint: proposal.blueprint }), /如何分享/)
})

test('only previous context may omit architecture', () => {
  const { architecture, ...legacy } = blueprint
  const prompt = promptFor({ ...input, current: files, previousBlueprint: legacy })
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!).previousBlueprint, legacy)
  const ai = { purpose: '撰写预算说明', input: '预算备注', output: '说明草稿' }
  for (const value of [plan, pause, build]) {
    const brief = value === plan ? { ...input, kind: 'plan' as const } : input
    const parse = (design: unknown) => normalizeDecision(brief, JSON.stringify({
      ...value, blueprint: { ...value.blueprint, architecture: design },
    }))
    const design = { ...architecture, ai }
    assert.deepEqual(parse(design).blueprint?.architecture, design)
    for (const invalid of [undefined, null, { ...architecture, modules: [] },
      { ...architecture, ai: undefined }, { ...architecture, ai: { ...ai, output: ' ' } },
      { ...architecture, ai: { ...ai, extra: true } }])
      assert.throws(() => parse(invalid), { message: 'Invalid model response' })
  }
})

test('approved scope governs runtime text tasks within the offline sandbox', () => {
  const prompt = promptFor({ ...input, plan: '按需翻译' })
  assert.match(prompt, /approvedPlan.*overrides conflicting earlier requests/)
  assert.match(prompt, /analysis, extraction, translation or question answering.*require runtime AI/)
  assert.match(prompt, /no direct network access.*only external exception.*confirmed.*each request/)
  assert.match(prompt, /direct call.*without aliases/)
})
