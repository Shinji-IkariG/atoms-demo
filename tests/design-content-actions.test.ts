import assert from 'node:assert/strict'
import test from 'node:test'
import { designFidelity } from '../bridge/design-fidelity.ts'
import type { Blueprint } from '../shared/intent.ts'

function check(instruction: string, expected: boolean | undefined) {
  for (const enabled of [false, true]) {
    const ai = enabled ? { purpose: '起草', input: '资料', output: '文章' } : null
    const draft: Blueprint = {
      goal: '编辑', steps: [], checks: [], limits: [], storage: '', questions: [],
      architecture: { audience: '作者', modules: [], flow: '编辑', recovery: '重试', ai },
    }
    const brief = { kind: 'plan' as const, original: instruction, current: null, instruction }
    const result = designFidelity(brief, draft, false)
    assert.equal(result?.review, expected !== undefined && expected !== enabled, instruction)
    assert.equal(draft.architecture?.ai, ai)
  }
}

for (const instruction of [
  '用 AI 写业务文章介绍网站功能',
  '用 AI 写网站推广文案',
  'Let AI write business articles about the app.',
  '工具内用 AI 生成业务文章',
  'In the tool, use AI to generate business articles.',
  'AI 生成写作工具，工具内用 AI 生成文章',
  'Have AI generate a writing tool where AI generates articles.',
  '用 AI 抽取文章要点',
  'Use AI to extract key points.',
  '用 AI 总结文章',
]) test(instruction, () => check(instruction, true))

for (const instruction of [
  '让 AI 开发一个写作工具',
  'Ask AI to develop a writing tool.',
  '让 AI 生成一个写作工具',
  'Have AI generate a writing tool.',
  'AI writes code for a writing tool.',
  '用 AI 抽取文章要点，后来决定不用 AI',
  'Use AI to extract key points. No AI after all.',
]) test(instruction, () => check(instruction, false))

for (const instruction of ['添加一个 AI 总结字段', 'Add an AI summary field.']) {
  test(instruction, () => check(instruction, undefined))
}
