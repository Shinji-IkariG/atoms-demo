import assert from 'node:assert/strict'
import test from 'node:test'
import { criticPrompt } from '../bridge/product-critic.ts'
import { promptFor } from '../bridge/prompt.ts'

const brief = { original: '整理书目', instruction: '添加书目', current: null }

test('plan and build scope write feedback to the current view', () => {
  for (const kind of ['plan', 'build'] as const) {
    const rules = promptFor({ ...brief, kind }).split('Here is the complete input')[0]!
    assert.match(rules, /For writes, synchronous appStore\.set true confirms only the current view/)
    assert.match(rules, /已更新本页.*Never claim server confirmation or fake network retries/)
    assert.match(rules, /The host reports online save status/)
    assert.match(rules, /Retain input and prior records on rejection or throw|On false or exception.*preserve editable input and prior records/)
  }
})

test('review distinguishes page updates from server receipts and checks rejected edits', () => {
  const rules = criticPrompt({ ...brief, kind: 'build' }, {}, null).split('\n{"brief":')[0]!
  assert.match(rules, /For writes, appStore\.set true confirms only the current view/)
  assert.match(rules, /Flag server confirmation claims, fake network retries or lost input on false\/throw/)
  assert.match(rules, /The host reports online save status/)
})
