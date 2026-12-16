import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planText } from '../shared/intent-view.ts'

const brief = { goal:'整理笔记', steps:['填写'], storage:'本地', limits:[], checks:['保存'], questions:[] }
const architecture = { audience:'学生', modules:['收集内容','展示结果'], flow:'先编辑再提交', recovery:'保留原文', ai:null }

test('旧版计划保持原文，明确的本地方案才标注本地逻辑', () => {
  assert.equal(planText(brief), '整理笔记\n1. 填写\n数据 · 本地\n验收 · 保存')
  const local = planText({ ...brief, architecture })
  assert.match(local, /本地逻辑/)
  assert.doesNotMatch(local, /发送字段/)
})

test('可编辑计划包含每项设计与应用内 AI 的输入和输出', () => {
  const ai = { purpose:'提炼要点', input:'标题和原文', output:'三行摘要' }
  const plan = planText({ ...brief, architecture:{ ...architecture, ai } })
  for (const line of [architecture.audience, ...architecture.modules, architecture.flow, ...Object.values(ai), architecture.recovery]) {
    assert.ok(plan.includes(line))
  }
  assert.doesNotMatch(plan, /仅用本地逻辑/)
})
