import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'

const build = (instruction: string) =>
  promptFor({ kind: 'build', original: instruction, instruction, current: null })

test('connected builds check repeated entry with saved details and separate option nodes', () => {
  for (const request of ['联动管理订单和库存', 'Manage linked orders and inventory']) {
    const prompt = build(request)
    assert.match(prompt, /another workspace.*return.*add a second.*saved details/i)
    assert.match(prompt, /fresh option node for each select and datalist/i)
  }
  for (const request of ['订单和库存联动的静态展示页', 'Read-only overview of orders and inventory']) {
    assert.doesNotMatch(build(request), /add a second|fresh option node/i)
  }
})
