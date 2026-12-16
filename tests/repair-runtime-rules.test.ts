import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { agentBuild } from '../shared/contracts.ts'
import { manualOnlyNote } from '../shared/manual-only.ts'

const request = 'Draft with AI'
const call = 'if (window.appAI?.available) return await window.appAI.generate({instruction,input})'
const current = {
  html: '<main><textarea id="draft"></textarea></main>',
  css: 'body{margin:0}' + ' '.repeat(28000),
  js: `async function draft(input, instruction) { ${call} }
    const editor = document.querySelector('#draft')
    editor.value = window.appStore.get('draft', '')
    editor.onchange = () => window.appStore.set('draft', editor.value)`,
}

async function capture(plan: string | undefined, local: boolean) {
  const rules: string[] = []
  const result = await createProduct({
    kind: 'build', original: request, instruction: request + '\n' + manualOnlyNote,
    selection: '#draft', plan, current,
  }, async (prompt, _schema, _effort, stage) => {
    if (stage === 'review') return '{"issues":[]}'
    const boundary = prompt.lastIndexOf('\n')
    rules.push(prompt.slice(0, boundary))
    const data = JSON.parse(prompt.slice(boundary + 1))
    // Leave the old call in a broken candidate so validation routes it to repair.
    if (stage === 'compose') {
      assert.deepEqual(data.previousFiles, current)
      return JSON.stringify({
        title: 'Draft', notes: 'Edit draft', scenario: null,
        blueprint: { goal: 'Draft', steps: ['Write', 'Save'], storage: 'Draft', checks: ['Editable'],
          questions: [], limits: [], architecture: { audience: 'Writer', modules: ['Editor'],
            flow: 'Edit draft', recovery: 'Retry', ai: local ? null : { purpose: 'Draft', input: 'Notes', output: 'Text' } } },
        patch: { edits: [{ file: 'js', find: call, replace: '@' + call }] },
      })
    }
    assert.equal(stage, 'repair')
    assert.ok(data.files.js.includes('@' + call))
    return JSON.stringify({ edits: [{ file: 'js', find: '@' + call, replace: local ? 'return input' : call }] })
  }, new AbortController().signal)
  assert.equal(rules.length, 2)
  assert.equal(agentBuild.parse(result).files.js.includes('appAI'), !local)
  return rules
}

test('approved local plan overrides existing AI in incremental and repair requests', async () => {
  for (const rule of await capture(request + '\n' + manualOnlyNote, true)) {
    assert.match(rule, /blueprint\.architecture\.ai=null/)
    assert.match(rule, /Remove all appAI calls/)
    assert.match(rule, /local form for manual writing and editing/)
    assert.match(rule, /Never simulate or claim a model call/)
    assert.doesNotMatch(rule, /window\.appAI|Preserve authorized AI|Only for approved AI/)
  }
})

test('only the exact final plan line disables authorized generation in both requests', async () => {
  for (const plan of [undefined, request, manualOnlyNote, request + '\n' + manualOnlyNote + ' ', manualOnlyNote + '\n' + request]) {
    for (const rule of await capture(plan, false)) {
      assert.ok(rule.includes('window.appAI?.available'))
      assert.match(rule, /await window\.appAI\.generate/)
      assert.match(rule, /per-request confirmation/)
      assert.doesNotMatch(rule, /Remove all appAI calls/)
    }
  }
})
