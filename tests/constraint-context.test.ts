import assert from 'node:assert/strict'
import test from 'node:test'
import { dropsRequirement } from '../bridge/plan-reflection.ts'

function missing(rule: string, audience: string, goal = rule, limits: string[] = []) {
  return dropsRequirement(rule, rule, {
    goal, steps: ['录入'], checks: ['已保存'], storage: '本地', limits, questions: [],
    architecture: { audience, modules: ['记录'], flow: '录入后保存', recovery: '重试', ai: null },
  })
}

test('渠道范围需要完整保留，不能用更宽的名单代替', () => {
  const rule = '渠道仅限简报'
  assert.equal(missing(rule, '成员'), false)
  assert.equal(missing(rule, '成员', '排期', [rule]), false)
  assert.equal(missing(rule, '成员', rule + '和邮件'), true)
})

test('权限修订须体现对应角色、动作及对象', () => {
  const rule = '允许成员编辑目录,其余权限不变'
  assert.equal(missing(rule, '成员与作者均可编辑目录'), false)
  assert.equal(missing(rule, '作者可编辑目录'), true)
  assert.equal(missing(rule, '成员不可编辑目录'), true)
  assert.equal(missing(rule, '成员可编辑摘要'), true)
  assert.equal(missing('成员不得删除目录', '成员不得删除目录'), false)
  assert.equal(missing('成员不得删除目录', '成员可删除目录'), true)
})

test('声明范围和使用者均不能替代数字、去重或验收证据', () => {
  for (const rule of ['每人仅限编辑3条记录', '禁止重复新增记录', '验收目标:成员不得删除目录']) {
    assert.equal(missing(rule, rule, rule, [rule]), true)
  }
})
