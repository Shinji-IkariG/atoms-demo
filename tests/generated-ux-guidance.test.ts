import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import { workspaceUxGuide } from '../bridge/workspace-ux.ts'

const guide = workspaceUxGuide()

for (const [language, instruction, focused] of [
  ['Chinese', '联动管理商品、库存和订单', '个人日历和待办清单'],
  ['English', 'Track orders, inventory and shipping', 'Personal budget calculator'],
] as const) {
  test(`${language} builds include one UX guide only for connected workflows`, () => {
    const brief = { original: instruction, instruction, current: null }
    const build = promptFor({ ...brief, kind: 'build' })
    assert.equal(build.split(guide).length, 2)
    assert.ok(!promptFor({ ...brief, kind: 'plan' }).includes(guide))
    assert.ok(!promptFor({ original: focused, instruction: focused, current: null, kind: 'build' }).includes(guide))
  })
}

test('first use, controls and recovery lead to concrete actions', () => {
  assert.match(guide, /empty.*direct action to create the first record/i)
  assert.match(guide, /every control.*visible result or omit/i)
  assert.match(guide, /stable IDs.*shared records.*refresh all affected views/i)
  assert.match(guide, /undo.*destructive.*failure.*keep input.*retry/i)
})

test('layout follows the task and fits narrow screens', () => {
  assert.match(guide, /colors and navigation.*confirmed tasks.*never.*templates/i)
  assert.match(guide, /one screen.*avoid bloated dashboards/i)
  assert.match(guide, /reflow at 360px without clipping/i)
})
