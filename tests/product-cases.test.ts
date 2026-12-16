import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createProject } from '../shared/contracts.ts'
import { productCases } from './fixtures/product-cases.ts'

test('benchmark cases have distinct identities and usable project prompts', () => {
  assert.ok(productCases.length >= 12)
  for (const key of ['id', 'prompt'] as const) {
    assert.equal(new Set(productCases.map(item => item[key].trim())).size, productCases.length)
  }
  for (const { id, prompt, scope, must, mustNot, journey } of productCases) {
    assert.match(id, /^[a-z][a-z0-9-]*$/)
    assert.ok(['focused', 'platform'].includes(scope), id)
    createProject.parse({ id: '00000000-0000-4000-8000-000000000001', prompt })
    assert.ok(must.length >= 2 && mustNot.length >= 1 && journey.length >= 2, id)
    const criteria = [...must, ...mustNot, ...journey].map(line => line.trim())
    assert.ok(criteria.every(Boolean), id)
    assert.equal(new Set(criteria).size, criteria.length, id)
  }
})

test('both scopes include Chinese and English prompts and matched domain contrasts', () => {
  for (const scope of ['focused', 'platform']) {
    const cases = productCases.filter(item => item.scope === scope)
    assert.ok(cases.some(item => /\p{Script=Han}/u.test(item.prompt)))
    assert.ok(cases.some(item => /^[A-Za-z]/.test(item.prompt)))
    for (const domain of ['marketing', 'waitlist', 'education', 'inventory', 'billing']) {
      const id = `${domain}-${scope}`
      assert.ok(cases.some(item => item.id === id), id)
    }
  }
})

test('retain client management, personal use and both clarification paths', () => {
  for (const id of ['clients-platform', 'personal-reading', 'clarify-registration', 'clarify-delivery']) {
    assert.ok(productCases.some(item => item.id === id), id)
  }
})
