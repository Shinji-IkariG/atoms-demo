import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { promptFor } from '../bridge/prompt.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const brief = { kind: 'build', original: '库存管理', instruction: '记录库存变化', current: null } as const
const proof = /At least one assertion in the final group must be false immediately before the last click\/fill\/select and stay true afterward/

test('first builds, replacements and incremental edits prove the last interaction', async () => {
  const current = { html: '<main></main>', css: '', js: '' }
  const prompts = [promptFor(brief), promptFor({ ...brief, current })]
  await assert.rejects(createProduct({ ...brief, current: { ...current, css: ' '.repeat(29000) } },
    async (prompt, _schema, _effort, phase) => {
      assert.equal(phase, 'compose')
      prompts.push(prompt)
      throw Error('captured compose')
    }, new AbortController().signal), /captured compose/)
  for (const prompt of prompts) {
    assert.match(prompt, proof)
    assert.match(prompt, /drop unrelated trailing navigation or assert a distinct result/)
    assert.match(prompt, /Preserve business results, reopen checks and prior regressions/)
    assert.match(prompt, /Never change UI to fit tests/)
  }
  assert.doesNotMatch(promptFor({ ...brief, kind: 'plan' }), proof)
})

test('review and source-only repair distinguish weak evidence from product defects', async () => {
  const prompts = new Map<string, string>()
  const candidate = reviewCases[3]!.candidate
  await createProduct(brief, async (prompt, _schema, _effort, phase) => {
    prompts.set(phase, prompt)
    if (phase === 'compose') return JSON.stringify({ ...candidate, changesLinkedRecords: true })
    if (phase === 'review') return JSON.stringify({ issues: [
      { priority: 'must', risk: 'handoff', checkpoint: 1, gap: '缺少记录入口', change: '增加入口' },
    ] })
    return JSON.stringify({ edits: [] })
  }, new AbortController().signal)
  for (const phase of ['review', 'repair']) {
    const prompt = prompts.get(phase) ?? ''
    assert.match(prompt, proof)
    assert.match(prompt, /Weak scenario evidence alone is no product defect/)
    assert.match(prompt, /Never change UI to fit tests/)
    assert.doesNotMatch(prompt, /drop unrelated trailing navigation/)
  }
})
