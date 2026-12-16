import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { criticPrompt } from '../bridge/product-critic.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

const brief = agentBrief.parse({
  kind: 'build', original: '个人换算工具', instruction: '个人换算工具', current: null,
})
const base = {
  title: '样例', notes: '声称已实测',
  files: { html: '<main></main>', css: '', js: '' },
}
const blueprint = {
  goal: '按客户整理稿件和脚本', steps: ['选择客户', '保存稿件'], storage: '按编号保存',
  checks: ['切换客户后各自可见'], limits: [], questions: [],
}

test('跨客户多视图保留动态模板线索，按批准范围找出待核对项', () => {
  const approved = { ...brief, plan: '客户、稿件、脚本、日历、待办' }
  const candidate = agentBuild.parse({
    ...base,
    files: { ...base.files, js: `document.onclick = () => {
      document.body.innerHTML = '<button>切换</button>'
      window.appStore.set('items', [])
    }` },
    blueprint: { ...blueprint, architecture: {
      audience: '编辑', modules: ['客户', '稿件与脚本'], flow: '选择后保存', ai: null, recovery: '重试',
    } },
  })
  const evidence = reviewEvidence(approved, candidate)
  const payload = JSON.parse(criticPrompt(approved, candidate, evidence).split('\n').at(-1)!)
  assert.deepEqual(payload.evidence, evidence)
  const { structure, coverage, scope } = payload.evidence
  assert.equal(structure.html.buttons, 0)
  assert.equal(structure.possibleTemplates.buttons, 1)
  assert.equal(structure.effects.storeWrites, 1)
  assert.equal(coverage.source, 'plan')
  assert.ok(coverage.reviewTerms.includes('日历'))
  assert.match(scope, /不得声称已测试/)
  assert.doesNotMatch(JSON.stringify(evidence), /声称已实测/)
})

test('候补登记的重开计划与输入回显分别标注，不重复传入样本', () => {
  const candidate = agentBuild.parse({ ...base, scenario: {
    name: '登记候补', reopen: { input: '#name', target: '#list' },
    steps: [
      { action: 'fill', selector: '#name', value: '虚构甲' },
      { action: 'value', selector: '#name', value: '虚构甲' },
      { action: 'click', selector: '#save', value: '' },
      { action: 'contains', selector: '#list', value: '虚构甲' },
    ],
  } })
  const result = reviewEvidence({ ...brief, instruction: '登记候补' }, candidate)
  const { guidance, ...steps } = JSON.parse(JSON.stringify(result)).scenario
  assert.match(guidance, /回显/)
  assert.deepEqual(steps, { actions: [1, 3], assertions: [2, 4], sameInput: [2], reopen: 'planned' })
  assert.doesNotMatch(JSON.stringify(result), /虚构甲/)
})

test('旧版店铺蓝图缺少架构，解析不完整时保留不确定性', () => {
  const candidate = agentBuild.parse({
    ...base, files: { ...base.files, js: 'function (' },
    blueprint: { ...blueprint, goal: '店铺库存', steps: ['扣减库存'], checks: ['余量更新'] },
  })
  const result = JSON.parse(JSON.stringify(reviewEvidence({ ...brief, instruction: '店铺库存' }, candidate)))
  assert.equal(result.blueprint.aiDeclared, null)
  assert.equal(result.coverage.source, 'instruction')
  assert.deepEqual(result.structure.incomplete, ['js'])
})

test('个人工具无蓝图或场景时不推断平台要求', () => {
  const result = reviewEvidence(brief, agentBuild.parse(base))
  assert.ok('blueprint' in result && 'scenario' in result && 'coverage' in result)
  assert.equal(result.blueprint, null)
  assert.equal(result.coverage, null)
  assert.equal(result.scenario, null)
})
