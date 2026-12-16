import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceUxGuide } from '../bridge/workspace-ux.ts'

const guide = workspaceUxGuide()

test('guide stays compact, plain English and domain independent', () => {
  assert.ok(guide.length <= 1400)
  assert.match(guide, /^[\x20-\x7e\n]+$/)
  assert.doesNotMatch(guide, /https?:|marketing|waitlist|storefront/i)
  assert.match(guide, /single task focused/i)
  assert.match(guide, /follow-up work independently/i)
})

test('navigation preserves context and distinguishes empty from filtered results', () => {
  assert.match(guide, /primary action/i)
  assert.match(guide, /mobile.*navigation.*back/i)
  assert.match(guide, /search or filters/i)
  assert.match(guide, /back restores.*selection.*scroll/i)
  assert.match(guide, /empty.*first record.*no matches.*clear filters/i)
})

test('linked workflows require observable changes within existing access', () => {
  assert.match(guide, /never invent.*capabilities/i)
  assert.match(guide, /preserve permissions and sharing scope/i)
  assert.match(guide, /stable IDs/i)
  assert.match(guide, /Manual acceptance.*chosen date.*2-8 offline steps without AI/)
  assert.match(guide, /another workspace.*verify.*change.*unrelated records/i)
})
