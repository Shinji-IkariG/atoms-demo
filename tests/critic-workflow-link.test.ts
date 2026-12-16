import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { criticPrompt } from '../bridge/product-critic.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

const brief = agentBrief.parse({ kind: 'build', original: '排期', instruction: '排期', current: null })
const blueprint = {
  goal: '排期', steps: ['保存排期'], storage: '本地', checks: ['查看记录'], limits: [], questions: [],
}
const architecture = {
  audience: '演示', modules: ['新建客户', '添加顾客', '日历'], flow: '各模块联动更新', ai: null, recovery: '重试',
}
const steps = [
  { action: 'fill', selector: '#entry', value: 'sample-731' },
  { action: 'value', selector: '#entry', value: 'sample-731' },
  { action: 'click', selector: '#save', value: '' },
  { action: 'visible', selector: '#calendar', value: '' },
]

function promptStructure(fields: object) {
  const candidate = agentBuild.parse({
    title: '排期', notes: '演示',
    files: { html: '<input id="entry"><button id="save">保存</button><section id="calendar">日历</section>', css: '', js: '' },
    ...fields,
  })
  const evidence = reviewEvidence(brief, candidate)
  const payload = JSON.parse(criticPrompt(brief, candidate, evidence).split('\n').at(-1)!)
  assert.deepEqual(payload.evidence, evidence)
  assert.match(payload.evidence.scope, /不得声称已测试/)
  assert.doesNotMatch(JSON.stringify(evidence), /sample-731|#calendar|#entry/)
  return payload.evidence.structure
}

test('复核指令标出重复职责、笼统联动和只有回显或可见性的场景', () => {
  const { workflow, html } = promptStructure({
    blueprint: { ...blueprint, architecture }, scenario: { name: '保存', steps },
  })
  assert.deepEqual(workflow.modules.repeated, [[1, 2]])
  assert.equal(workflow.possibleHandoff, false)
  assert.equal(workflow.scenario, 'no-outcome-beyond-visibility-or-echo')
  assert.equal(html.sectionsWithoutControls, 1)
  assert.match(workflow.guidance, /不证明缺失/)
  assert.doesNotMatch(JSON.stringify(workflow), /新建客户|添加顾客|各模块联动更新/)
})

test('复核指令将跨视图交接和结果断言分别列为可能线索', () => {
  const { workflow } = promptStructure({
    blueprint: { ...blueprint, architecture: { ...architecture, flow: '排期同步到日历' } },
    scenario: { name: '保存', steps: [...steps, { action: 'contains', selector: '#calendar', value: 'sample-731' }] },
  })
  assert.equal(workflow.possibleHandoff, true)
  assert.equal(workflow.scenario, 'possible-outcome')
})

test('旧蓝图保留场景线索，无蓝图和场景时不推断交接', () => {
  const legacy = promptStructure({ blueprint, scenario: { name: '保存', steps } }).workflow
  assert.equal(legacy.modules, null)
  assert.equal(legacy.possibleHandoff, null)
  assert.equal(legacy.scenario, 'no-outcome-beyond-visibility-or-echo')
  const absent = promptStructure({}).workflow
  assert.equal(absent.modules, null)
  assert.equal(absent.possibleHandoff, null)
  assert.equal(absent.scenario, 'absent')
})
