import assert from 'node:assert/strict'
import test from 'node:test'
import { productJourneyGuide } from '../bridge/product-journey.ts'
import { scenario } from '../shared/checks.ts'
import { reopenPlan } from '../shared/reopen.ts'

test('repeat entry checks both records after the second save within the existing budget', () => {
  const guide = productJourneyGuide()
  assert.match(guide, /For repeat entry.*save one record.*reopen New.*reuse prior values if available.*save a distinct second record.*assert both visible.*same list/)
  assert.match(guide, /over-budget two-record flows to manual acceptance/)
  assert.match(guide, /For a single task check its outcome/)
})

test('a second entry can reuse a saved option and still check both names in eight steps', () => {
  const rule = scenario.parse({
    name: 'Add two entries',
    reopen: { input: '', target: '' },
    steps: [
      { action: 'fill', selector: '#name', value: 'Maple' },
      { action: 'click', selector: '#save', value: '' },
      { action: 'click', selector: '#new', value: '' },
      { action: 'select', selector: '#related', value: 'Maple' },
      { action: 'fill', selector: '#name', value: 'Birch' },
      { action: 'click', selector: '#save', value: '' },
      { action: 'contains', selector: '#entry-names', value: 'Maple' },
      { action: 'contains', selector: '#entry-names', value: 'Birch' },
    ],
  })
  assert.equal(reopenPlan(rule), null)
  assert.equal(scenario.safeParse({ ...rule, steps: [rule.steps[2], ...rule.steps] }).success, false)
})
