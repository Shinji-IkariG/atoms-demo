import assert from 'node:assert/strict'
import test from 'node:test'
import { scenario, type Scenario } from '../shared/checks.ts'
import { reopenPlan, trialSteps } from '../shared/reopen.ts'

type Step = Scenario['steps'][number]
const fill: Step = { action:'fill', selector:'#title', value:'Maple' }
const contains = (selector:string, value = fill.value):Step => ({ action:'contains', selector, value })
const click = (selector:string):Step => ({ action:'click', selector, value:'' })
function rule(...steps:Step[]) {
  return scenario.parse({ name:'Save', reopen:{ input:'#title', target:'#records' }, steps:[fill, ...steps] })
}

test('draft echoes follow the marker through submission and stop before deletion', () => {
  const original = rule({ ...fill, action:'value' }, contains('#preview'), contains('#records'),
    click('#save'), contains('#records'), click('#delete'), contains('#status','Empty'))
  const before = structuredClone(original)
  assert.deepEqual(reopenPlan(original), { entry:0, check:5, target:'#records' })
  assert.deepEqual(trialSteps(original,'Oak'), [
    { ...fill, value:'Oak' }, { ...fill, action:'value', value:'Oak' },
    contains('#preview','Oak'), contains('#records','Oak'), click('#save'), contains('#records','Oak'),
  ])
  assert.deepEqual(original, before)
})

test('prefer the record over a draft saved by an earlier click', () => {
  const original = rule(click('#draft'), contains('#preview'), click('#submit'), contains('#records'),
    click('#archive-tab'), contains('#archive'))
  assert.equal(reopenPlan(original)?.check, 4)
})

test('a saved row on another tab can differ from the fresh-load target', () => {
  const original = rule(contains('#preview'), click('#save'), click('#queue-tab'), contains('#queue'),
    click('#next-tab'), contains('#next'))
  assert.deepEqual(reopenPlan(original), { entry:0, check:4, target:'#records' })
  assert.deepEqual(trialSteps(original,'Oak'), [
    { ...fill, value:'Oak' }, contains('#preview','Oak'), click('#save'), click('#queue-tab'), contains('#queue','Oak'),
  ])
})

test('allow a single autosave assertion but reject an echo alone before submission', () => {
  assert.equal(reopenPlan(rule(contains('#records')))?.check, 1)
  assert.equal(trialSteps(rule(contains('#preview'), click('#save'), contains('#status','Done')), 'Oak'), null)
  assert.equal(reopenPlan(rule(contains('#title'))), null)
})
