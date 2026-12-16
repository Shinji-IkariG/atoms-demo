import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'

test('approved build covers unavailable AI before interaction and consent on each send', async () => {
  const original = 'Manage linked customers, quotes and orders in a workspace.'
  const plan = original + ' Enter fields manually or use AI to extract them from selected text.'
  const stop = new Error('Stop at the model boundary')
  await assert.rejects(createProduct({ kind: 'build', original, instruction: original, current: null, plan },
    async (prompt, _schema, _effort, phase) => {
      assert.equal(phase, 'compose')
      const rules = prompt.split('Here is the complete input as JSON:')[0]!
      assert.match(rules, /window\.appAI\?\.available on render.*false or absent.*core manual fields first.*disable AI actions/)
      assert.match(rules, /replace AI instructions with one short unavailable hint.*Never fake answers/)
      assert.match(rules, /When available.*exact instruction and input.*host confirmation each time/)
      assert.match(rules, /window\.appAI\?\.available before each request.*await window\.appAI\.generate\(\{instruction,input\}\)/)
      throw stop
    }, new AbortController().signal), error => error === stop)
})
