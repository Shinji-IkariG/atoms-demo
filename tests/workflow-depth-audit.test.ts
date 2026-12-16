import assert from 'node:assert/strict'
import test from 'node:test'
import type { Scenario } from '../shared/checks.ts'
import { structureEvidence } from '../bridge/structure-audit.ts'

const files = { html: '', css: '', js: '' }
function audit(modules: string[], flow: string, scenario?: Scenario) {
  return structureEvidence(files, {
    blueprint: {
      goal: 'demo', steps: ['start'], storage: 'local', checks: ['inspect'], limits: [], questions: [],
      architecture: { audience: 'demo', modules, flow, ai: null, recovery: 'retry' },
    },
    scenario,
  }).workflow!
}

for (const [language, generic, create, synonym, edit, isolated, linked] of [
  ['中文', '提供数据管理功能', '新建客户', '添加顾客', '修改客户', '分别打开列表和日历查看详情', '预约同步到日历'],
  ['English', 'Data management module', 'Create clients', 'Add customers', 'Edit clients',
    'Open the list and calendar to inspect details', 'Booking updates the calendar view'],
] as const) {
  test(language + ' distinguishes repeated responsibilities from distinct actions', () => {
    const hints = audit([generic, create, synonym, edit], isolated)
    assert.deepEqual(hints.modules, { generic: [1], repeated: [[2, 3]] })
    assert.equal(hints.possibleHandoff, false)
    assert.equal(hints.scenario, 'absent')
    assert.equal(audit([create, edit], linked).possibleHandoff, true)
    assert.equal(audit([create], isolated).possibleHandoff, null)
  })
}

test('only assertions after an action beyond visibility and input echo suggest an outcome', () => {
  const scenario: Scenario = { name: 'demo', steps: [
    { action: 'contains', selector: '#list', value: 'before' },
    { action: 'fill', selector: '#entry', value: 'sample-input' },
    { action: 'value', selector: '#entry', value: 'sample-input' },
    { action: 'click', selector: '#save', value: '' },
    { action: 'visible', selector: '#list', value: '' },
  ] }
  assert.equal(audit(['登记'], '保存', scenario).scenario, 'no-outcome-beyond-visibility-or-echo')
  scenario.steps.push({ action: 'contains', selector: '#list', value: 'sample-input' })
  const hints = audit(['Register'], 'Save', scenario)
  assert.equal(hints.scenario, 'possible-outcome')
  assert.ok(!JSON.stringify(hints).includes('sample-input'))
})

test('controls in one panel do not mask prose-only siblings or dynamic sections', () => {
  const hints = structureEvidence({
    ...files,
    html: '<section><section><input><button>Add</button></section></section><div role="tabpanel">查看</div>',
    js: 'root.innerHTML = "<section>Overview</section><section><select></select></section>"',
  })
  assert.equal(hints.html.sectionsWithoutControls, 1)
  assert.equal(hints.possibleTemplates.sectionsWithoutControls, 1)
})

test('a general promise of linkage does not identify a transfer or view change', () => {
  assert.equal(audit(['排期', '日历'], '各模块联动更新').possibleHandoff, false)
  assert.equal(audit(['Schedule', 'Calendar'], 'All views are linked').possibleHandoff, false)
  assert.equal(audit(['排期', '日历'], '修改排期后日历自动刷新').possibleHandoff, true)
})

test('legacy context leaves module and handoff evidence unknown', () => {
  const hints = structureEvidence(files, { blueprint: null }).workflow!
  assert.equal(hints.modules, null)
  assert.equal(hints.possibleHandoff, null)
})
