import assert from 'node:assert/strict'
import test from 'node:test'
import { parse } from 'acorn'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

test('四个独立场景覆盖两种评审结论', () => {
  assert.equal(reviewCases.length, 4)
  assert.equal(new Set(reviewCases.map(item => item.label)).size, 4)
  assert.deepEqual(reviewCases.filter(item => item.missing).map(item => item.label).sort(),
    ['纸灯内容社', '青苔陶艺课'].sort())
})

for (const { label, brief, candidate } of reviewCases) {
  test(label + '的盲测输入符合构建协议', () => {
    assert.deepEqual(agentBrief.parse(brief), brief)
    assert.deepEqual(agentBuild.parse(candidate), candidate)
    assert.ok(candidate.blueprint?.architecture)
    assert.ok(candidate.scenario)
    assert.deepEqual(candidate.suggestions, [])
    for (const step of candidate.scenario.steps) {
      assert.ok(candidate.files.html.includes('id="' + step.selector.slice(1) + '"'), step.selector)
    }
    parse(candidate.files.js, { ecmaVersion: 'latest' })
  })
}
