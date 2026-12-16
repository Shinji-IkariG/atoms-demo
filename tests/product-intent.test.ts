import assert from 'node:assert/strict'
import test from 'node:test'
import { productIntentGuide } from '../bridge/product-intent.ts'
import type { Blueprint } from '../shared/intent.ts'

const guide = productIntentGuide()

test('guide stays compact and independent of the example domains', () => {
  assert.ok(guide.length <= 1800)
  assert.doesNotMatch(guide, /marketing|calendar|script\b|waitlist|storefront|inventory/i)
  assert.match(guide, /single task focused/)
  assert.match(guide, /Never choose a layout by keyword or invent user data/)
})

test('connected work has distinct outputs, independent follow-up and observable checks', () => {
  const paths = ['modules', 'flow', 'ai'] satisfies (keyof NonNullable<Blueprint['architecture']>)[]
  for (const key of paths) assert.ok(guide.includes(`architecture.${key}`))
  assert.match(guide, /distinct deliverable/)
  assert.match(guide, /shared records/)
  assert.match(guide, /follow-up work independently.*source linked/)
  assert.match(guide, /checks.*another relevant module.*expected value or state after reopening/)
  assert.match(guide, /unrelated data stays separate/)
})

test('revisions retain scope and substitutions require a decision', () => {
  assert.match(guide, /feedback.*Preserve other goals.*sharing boundaries and permissions/)
  assert.match(guide, /unsupported actions.*Before substituting.*questions.*feasible alternative/)
  assert.match(guide, /confirmation per request.*manual recovery/)
})
