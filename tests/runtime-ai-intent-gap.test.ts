import assert from 'node:assert/strict'
import test from 'node:test'
import { designFidelity } from '../bridge/design-fidelity.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import { productIntentGuide } from '../bridge/product-intent.ts'

function proposal(enabled: boolean): Blueprint {
  return {
    goal: '编辑便笺', steps: ['打开便笺'], storage: '本地', checks: ['保存'], questions: [], limits: [],
    architecture: { modules: ['便笺'], audience: '作者', flow: '编辑', recovery: '保留输入',
      ai: enabled ? { purpose: '润色', input: '所选文字', output: '候选稿' } : null },
  }
}

function check(instruction: string, enabled: boolean, original = instruction) {
  const brief = { kind: 'plan' as const, instruction, original, current: null }
  const expected = proposal(enabled)
  const other = proposal(!enabled)
  const mismatch = designFidelity(brief, other, false)
  assert.equal(mismatch?.review, true, instruction)
  assert.equal(mismatch?.retainDraft(expected), false)
  const match = designFidelity(brief, expected, false)
  assert.equal(match?.review, false)
  assert.equal(match?.retainDraft(other), true)
}

test('runtime drafting and cancellation trigger review only on a conflict', () => {
  check('Have AI draft a short note.', true)
  check('Use AI to build an app where AI rewrites notes.', true)
  check('模型依据标记段落撰写摘要，取消本次AI请求后保留原稿', true)
  check('用AI生成一个阅读工具', false)
  check('Use AI to build a notebook.', false)
  check('Never use AI to draft notes.', false)
  check('Disable AI for this editor.', false)
  check('No AI in the editor.', false)
})

test('a revised plan uses current choices without borrowing old permission', () => {
  const old = planText(proposal(true))
  check(old + '\n请优先采纳我的反馈：改为手写', false)
  check(old + '\nFeedback: Write by hand.', false)
  check('Edit notes without AI.', false, 'Use AI to draft notes.')
  check('AI润色便笺', true, '禁用AI')
  assert.match(productIntentGuide(), /Replan changed permissions.*user confirmation per request/)
})
