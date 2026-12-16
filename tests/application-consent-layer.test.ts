import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'

for (const current of [null, { html: '<main></main>', css: '', js: '' }]) {
  test(`${current ? 'expanded' : 'new'} workspace delegates AI confirmation to the host`, () => {
    const original = 'Manage linked customers, quotes and orders in a workspace.'
    const instruction = 'Extend the workspace to manage linked customers, quotes and orders. Use AI to extract editable fields from selected text.'
    const rules = promptFor({ kind: 'build', original, instruction, current, plan: original + ' ' + instruction })
      .split('Here is the complete input as JSON:')[0]!
    assert.match(rules, /approved AI purposes only.*false or absent.*core manual fields first.*disable AI actions/)
    assert.match(rules, /exact instruction and input beside one clear AI action/)
    assert.match(rules, /Require host confirmation each time\. No in-app confirmation or auto-submit/)
    assert.match(rules, /Never overwrite work before explicit acceptance/)
    assert.match(rules, /trusted user click or submit handler.*await window\.appAI\.generate/)
  })
}
