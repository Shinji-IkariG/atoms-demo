import assert from 'node:assert/strict';
import test from 'node:test';
import { productImplementationGuide } from '../bridge/product-implementation.ts';

test('implementation guidance fits the English prompt budget and stays domain neutral', () => {
  const guide = productImplementationGuide();
  assert.ok(guide.length > 0 && guide.length <= 1600);
  assert.match(guide, /^[\x20-\x7e\n]+$/);
  assert.doesNotMatch(guide, /\b(marketing|scripts?|calendar|waitlist|storefront|inventory)\b/i);
  assert.match(guide, /single task focused/i);
});

test('approved work is reachable, linked and independently editable', () => {
  const guide = productImplementationGuide();
  assert.match(guide, /each approved requirement.*clickable entry.*reopen/i);
  assert.match(guide, /distinct.*view.*shared state/i);
  assert.match(guide, /each deliverable type.*editable fields.*result/i);
  assert.match(guide, /existing record.*next approved action.*independently.*source/i);
});

test('acceptance checks cover real changes, record isolation and capability limits', () => {
  const guide = productImplementationGuide();
  assert.match(guide, /no dead navigation.*fake charts.*simulated success/i);
  assert.match(guide, /sharing and permissions.*required consent/i);
  assert.match(guide, /failure or cancellation.*editable/i);
  assert.match(guide, /Manual acceptance.*two records.*2-8 offline steps without AI/);
  assert.match(guide, /two records.*reopen.*actual values.*other record stayed unchanged/i);
});
