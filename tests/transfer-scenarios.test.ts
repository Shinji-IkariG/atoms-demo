import assert from 'node:assert/strict'
import test from 'node:test'
import { productDepth } from '../bridge/product-depth.ts'
import { promptFor } from '../bridge/prompt.ts'
import { transferScenarios } from './fixtures/transfer-scenarios.ts'

const buildChecks = {
  theatre: /complete that step independently.*link the outcome back to its source/,
  observatory: /按资源与时段校验名额.*确认才占用.*取消只释放一次.*不会超订/,
  museum: /Exclude archived items from active lists and active totals.*Retain them in historical totals/,
  ecology: /Validate references and stage related changes together.*derive counts, reports and totals from committed records/,
  lyrics: /send only user-selected input.*editable and separate until reviewed and explicitly saved.*manual editing available/,
  rhythm: /Implement deterministic sorting or calculations with general local rules.*ai=null/,
} satisfies Record<keyof typeof transferScenarios, RegExp>

const linkedPlan = /follow-up work independently.*source linked/
const linkedBuild = /Link views and related records by ID, never by name or position/

for (const id of Object.keys(transferScenarios) as (keyof typeof transferScenarios)[]) {
  const { prompt, scope } = transferScenarios[id]
  test(`${id} routes planning and implementation from the blind request`, () => {
    for (const kind of ['plan', 'build'] as const) {
      const brief = { current: null, kind, original: prompt, instruction: prompt }
      assert.equal(productDepth(brief), scope, kind)
      const output = promptFor(brief)
      const boundary = output.lastIndexOf('\n')
      assert.deepEqual(JSON.parse(output.slice(boundary + 1)), { projectGoal: prompt, previousFiles: null, request: prompt })
      const guidance = output.slice(0, boundary)
      const linked = kind === 'plan' ? linkedPlan : linkedBuild
      if (scope === 'platform') assert.match(guidance, linked)
      else assert.doesNotMatch(guidance, linked)
      if (kind === 'build') assert.match(guidance, buildChecks[id])
      if (id === 'ecology' && kind === 'plan') assert.match(guidance, /blank vs zero/)
      if (id === 'lyrics' && kind === 'plan') assert.match(guidance, /confirmation per request.*manual recovery/)
      assert.doesNotMatch(guidance, /内容运营按客户或品牌/)
    }
  })
}

test('approved rhythm game drops the earlier linked writing workflow', () => {
  const original = transferScenarios.lyrics.prompt
  const brief = { current: null, kind: 'build' as const, original, instruction: original }
  assert.match(promptFor(brief), linkedBuild)
  const revised = { ...brief, plan: transferScenarios.rhythm.prompt }
  assert.equal(productDepth(revised), 'focused')
  const output = promptFor(revised)
  assert.doesNotMatch(output, linkedBuild)
  assert.equal(JSON.parse(output.split('\n').at(-1)!).approvedPlan, revised.plan)
})
