import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { criticPrompt } from '../bridge/product-critic.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

test('单视图复核区分同名新增与指定记录更正，并限定适用范围', () => {
  const instruction = '保存多条预约，可修改指定预约'
  const brief = agentBrief.parse({ kind: 'build', original: instruction, instruction, current: null })
  const candidate = agentBuild.parse({
    title: '工具', notes: '示例', files: { html: '<main></main>', css: '', js: '' },
  })
  const prompt = criticPrompt(brief, candidate, reviewEvidence(brief, candidate))
  const { review } = JSON.parse(prompt.split('\n').at(-1)!).evidence
  const checks = review.filter((line: string) => line.includes('独立记录'))
  assert.equal(checks.length, 1)
  const [check] = checks
  assert.doesNotMatch(check, /跨区协作/)
  assert.match(check, /仅当需求允许保存多条独立记录.*同名.*不同时间或地点.*第二条.*覆盖第一条/)
  assert.match(check, /若允许修改.*按 ID 选中.*另一条不变.*重开.*appStore\.get.*两条/)
  assert.match(check, /单实体.*按唯一键更新.*跳过/)
})
