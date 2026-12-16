import assert from 'node:assert/strict'
import test from 'node:test'
import { dataDesignGuide } from '../bridge/data-design.ts'

test('guide stays compact and does not assume populated project data', () => {
  const guide = dataDesignGuide()
  assert.ok(guide.length <= 1450)
  assert.match(guide, /^[\x20-\x7e\n]+$/)
  assert.match(guide, /single tasks simple/i)
  assert.match(guide, /real project data is not injected/i)
  assert.match(guide, /never seed invented/i)
})

test('linked workflows remain consistent through edits, removal and reopening', () => {
  const guide = dataDesignGuide()
  assert.match(guide, /stable unique ID/)
  assert.match(guide, /link views .* by ID/i)
  assert.match(guide, /reopen .*next step/)
  assert.match(guide, /independent .*status and due date/)
  assert.match(guide, /YYYY-MM-DD/)
  assert.match(guide, /exclude archived .*active totals.*historical totals/i)
  assert.match(guide, /calculations from draft inputs without saving/)
  assert.match(guide, /block deletion .*resolve links/i)
  assert.match(guide, /derive .*totals from committed records/)
})

test('writes preserve prior state and AI drafts require review', () => {
  const guide = dataDesignGuide()
  assert.match(guide, /on open .*explicit commit.*window\.appStore\.get\(key, fallback\)/i)
  assert.match(guide, /unknown fields .*state and records/)
  assert.match(guide, /window\.appStore\.set\(key, next\).*try\/catch.*Only on true/)
  assert.match(guide, /false or throw .*keep edits and prior data/)
  assert.match(guide, /on request when window\.appAI\.available/)
  assert.match(guide, /editable .*reviewed and explicitly saved/)
  assert.match(guide, /manual editing/)
})
