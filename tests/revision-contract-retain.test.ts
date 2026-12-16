import assert from 'node:assert/strict'
import test from 'node:test'
import { incrementalPrompt } from '../bridge/incremental.ts'

const current = {
  html: '<button id="edit">编辑</button>',
  css: '',
  js: "const data = appStore.get('items', { rows: [], legacy: {} })",
}

function rulesFor(instruction: string) {
  const prompt = incrementalPrompt({ kind: 'build', original: '记录清单', current, instruction })
  const split = prompt.lastIndexOf('\n')
  const context = JSON.parse(prompt.slice(split + 1))
  assert.deepEqual(context.previousFiles, current)
  assert.deepEqual(context.sourceHints.fallbackFields, ['rows', 'legacy'])
  return prompt.slice(0, split)
}

test('requested summaries track source changes and lead back to contributing records', () => {
  const rules = rulesFor('增加每周汇总')
  assert.match(rules, /recompute from source rows on correction, cancellation or delivery/)
  assert.match(rules, /Link totals to contributing rows/)
  assert.match(rules, /stable IDs and links.*refresh affected totals and views after commit/)
  assert.match(rules, /Preserve permissions.*unknown fields on state and records/)
  assert.match(rules, /Only for approved AI.*explicit action.*per-request confirmation/)
  assert.match(rules, /Preserve manual editing and accepted drafts on failure/)
})

test('unrelated edits keep summary work conditional on explicit scope', () => {
  assert.match(rulesFor('改变按钮颜色'), /Only if adding a requested summary to a stateful app:/)
})
