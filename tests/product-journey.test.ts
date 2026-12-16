import assert from 'node:assert/strict'
import test from 'node:test'
import { productJourneyGuide } from '../bridge/product-journey.ts'
import { scenario } from '../shared/checks.ts'
import { trialSteps } from '../shared/reopen.ts'

test('guide bounds offline checks and requires a business outcome', () => {
  const guide = productJourneyGuide()
  assert.ok(guide.length <= 1050)
  assert.match(guide, /^[ -~\n]+$/)
  for (const phrase of [
    'shared/checks.ts', '2-8 offline steps', 'Never trigger AI generation or external sends',
    "chosen day's row", 'two-record flows to manual acceptance', 'downstream view', 'same user', 'edit or advance that record', 'single task',
    'fail before the change', 'Tab clicks', 'unique stable CSS', 'recheck the same', 'exactly the filled text',
    'fresh load without navigation', 'both to ""',
  ]) assert.ok(guide.includes(phrase), phrase)
})

test('reopen probes the saved title before the same user advances the item', () => {
  const rule = scenario.parse({
    name: 'Schedule a draft',
    reopen: { input: '#title', target: '#recent .item-title' },
    steps: [
      { action: 'fill', selector: '#title', value: 'Moonleaf' },
      { action: 'click', selector: '#save', value: '' },
      { action: 'click', selector: '#open-queue', value: '' },
      { action: 'contains', selector: '#queue .item-title', value: 'Moonleaf' },
      { action: 'fill', selector: '#date', value: '2031-04-08' },
      { action: 'click', selector: '#schedule', value: '' },
      { action: 'click', selector: '#open-calendar', value: '' },
      { action: 'contains', selector: '#calendar [data-date="2031-04-08"] .scheduled-title', value: 'Moonleaf' },
    ],
  })
  const trial = trialSteps(rule, 'Sunfern')
  assert.deepEqual(trial?.map(step => step.value), ['Sunfern', '', '', 'Sunfern'])
  assert.ok(rule.steps.at(-1)?.selector.includes(rule.steps[4]!.value))
  assert.equal(rule.steps.at(-1)?.value, 'Moonleaf')
  assert.equal(trialSteps({ ...rule, reopen: { input: '', target: '' } }, 'Sunfern'), null)
})
