import assert from 'node:assert/strict'
import test from 'node:test'
import { reflectOnPlan } from '../bridge/plan-reflection.ts'
import type { AgentBrief } from '../shared/contracts.ts'

function policy(original: string, instruction: string, draft: unknown, plan?: string) {
  const brief: AgentBrief = { kind: 'plan', current: null, original, instruction, ...(plan ? { plan } : {}) }
  const prompt = reflectOnPlan(brief, draft)
  const boundary = prompt.lastIndexOf('\n') + 1
  assert.deepEqual(JSON.parse(prompt.slice(boundary)), { brief, draft })
  assert.ok(boundary > 0 && boundary <= 3400)
  return prompt.slice(0, boundary)
}

test('handoffs, trigger guards and recovery are explicit even when draft checks are vague', () => {
  for (const original of [
    '借阅者归还后，下一位预约者才能借到同一本书。',
    '参赛者提交作品，评分完成后更新对应组别排名。',
    '领养申请通过后同步动物档案，重复提交不能重复登记。',
  ]) {
    const rules = policy(original, '重新打开后能继续处理。', { blueprint: { checks: ['流程正常'] } })
    assert.match(rules, /Repair gaps directly in blueprint/)
    assert.match(rules, /business roles.*trigger and precondition.*shared record before\/after.*next actor/)
    assert.match(rules, /storage.*IDs, ownership, links.*reopening.*resume editing/)
    assert.match(rules, /recovery.*retained input.*last valid state.*retry without duplicate effects/)
    assert.match(rules, /checks.*setup, action and observable expected values.*cross-role updates.*unrelated records unchanged.*blocked triggers.*failure then retry.*reopening the same saved record/)
  }
})

test('explicit cuts and settled choices outrank draft scope and questions', () => {
  const rules = policy('排练日历和提醒', '去掉提醒，颜色自定。', {
    questions: ['日历用什么颜色？'], goal: '恢复提醒并添加账号',
  }, '只保留本地排练日历')
  assert.match(rules, /final approved scope.*Preserve remaining intent.*Never restore explicit cuts/)
  assert.match(rules, /Invent no .*login or live backend/)
  assert.match(rules, /never infer accounts or permissions/)
  assert.match(rules, /Ask only about unresolved blockers changing the first-release workflow or feasibility/)
  assert.match(rules, /Never re-ask answered questions.*Default reversible details.*Approved plan or no blockers: questions \[\]/)
})
