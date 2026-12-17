import assert from 'node:assert/strict'
import test from 'node:test'
import { incrementalPrompt } from '../bridge/incremental.ts'
import { promptFor } from '../bridge/prompt.ts'
import { repairPrompt } from '../bridge/source-repair.ts'
import type { AgentBrief } from '../shared/contracts.ts'

const current = { html: '<button>草稿</button>', css: 'button{color:red}', js: '' }
const brief: AgentBrief = {
  kind: 'build', original: '写稿、排期和发布', instruction: '按钮改蓝色', current,
  previousBlueprint: {
    goal: '写稿', steps: ['编辑'], storage: '临时', checks: ['可编辑'],
    limits: ['不排期', '不发布'], questions: [],
  },
}

function checkEdit(input: AgentBrief) {
  for (const prompt of [promptFor(input), incrementalPrompt(input), repairPrompt(input, input.current!, [])]) {
    const split = prompt.lastIndexOf('\n')
    const rules = prompt.slice(0, split)
    const data = JSON.parse(prompt.slice(split + 1))
    const repair = !!data.files
    assert.match(rules, repair ? /plan overrides instruction\. original is background only/ :
      /approvedPlan overrides request\. projectGoal is background only/)
    assert.match(rules, /Never restore absent features from it/)
    assert.equal(data.request ?? data.instruction, input.instruction)
    assert.deepEqual(data.previousFiles ?? data.files, input.current)
    assert.deepEqual(data.previousBlueprint, input.previousBlueprint)
    if (input.previousBlueprint) {
      assert.match(rules, /Keep source behavior and applicable previousBlueprint limits unless explicitly changed/)
      if (!repair) assert.match(rules, /Summarize retained limits in blueprint\.limits/)
    } else {
      assert.match(rules, /Keep source behavior unless explicitly changed/)
    }
  }
}

test('successive color edits carry exclusions through each build and repair', () => {
  checkEdit(brief)
  checkEdit({ ...brief, current: { ...current, css: 'button{color:blue}' }, instruction: '改绿色' })
})

test('an explicit change can lift one exclusion while retaining the other', () => {
  checkEdit({ ...brief, instruction: '现在允许排期，仍不发布' })
})

test('source alone anchors edits and initial builds and plans stay unchanged', () => {
  checkEdit({ ...brief, previousBlueprint: undefined })
  assert.doesNotMatch(promptFor({ ...brief, kind: 'plan' }), /background only/)
  const initial = { ...brief, current: null }
  assert.doesNotMatch(promptFor(initial), /background only/)
  assert.doesNotMatch(repairPrompt(initial, current, []), /background only/)
})
