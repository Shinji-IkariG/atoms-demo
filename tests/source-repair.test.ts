import assert from 'node:assert/strict'
import test from 'node:test'
import { applyRepair, repairPrompt, repairSchema } from '../bridge/source-repair.ts'
import { MAX_SOURCE } from '../shared/limits.ts'

const files = Object.freeze({
  html: '<main id="desk"><button>Save</button></main>',
  css: 'button { color: red; margin: 0 }',
  js: 'const records = window.appStore.get("drafts", []); render(records)',
})
const edit = { file: 'html', find: 'Save', replace: 'Commit' }
const raw = (...edits: unknown[]) => JSON.stringify({ edits })
const invalid = { name: 'Error', message: 'Invalid source repair' }

test('strict SDK contract and repair context use the candidate as the sole source', () => {
  const schema = JSON.parse(JSON.stringify(repairSchema))
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(schema.required, ['edits'])
  const item = schema.properties.edits.items
  assert.equal(item.additionalProperties, false)
  assert.deepEqual(item.required, ['file', 'find', 'replace'])
  assert.deepEqual(item.properties.file.enum, ['html', 'css', 'js'])
  for (const instruction of ['多客户稿件、脚本、日历和待办', '登记候补', '管理店铺', '个人计时器']) {
    const prompt = repairPrompt({
      kind: 'build', original: '示例需求', instruction, plan: '批准的范围',
      current: { ...files, html: 'obsolete' }, selection: '#desk',
    }, files, ['missing action'])
    for (const part of [instruction, '批准的范围', '#desk', 'missing action', JSON.stringify(files),
      'window.appAI.generate', 'window.appStore', 'selectors']) assert.ok(prompt.includes(part))
    assert.ok(!prompt.includes('obsolete'))
  }
})

test('extends all three files without interpreting replacement tokens or running code', () => {
  const html = '<aside id="next">$&</aside></main>'
  const js = 'render(records); throw new Error("must never run")'
  const result = applyRepair(files, raw(
    { file: 'html', find: '</main>', replace: html }, edit,
    { file: 'css', find: 'red', replace: 'blue' },
    { file: 'js', find: 'render(records)', replace: js },
  ))
  assert.deepEqual(result, {
    html: '<main id="desk"><button>Commit</button>' + html,
    css: files.css.replace('red', 'blue'),
    js: files.js.replace('render(records)', js),
  })
})

test('matches original offsets only, even if replacement creates another match', () => {
  const first = { ...edit, find: 'Sav', replace: 'desk' }
  const second = { ...edit, find: 'desk', replace: 'main' }
  assert.equal(applyRepair(files, raw(first, second)).html, '<main id="main"><button>deske</button></main>')
  assert.throws(() => applyRepair(files, raw(edit, { ...edit, find: 'Commit' })), invalid)
})

test('rejects malformed, ambiguous, overlapping and ineffective batches without disclosing text', () => {
  for (const input of [
    '{"edits":[],"edits":[' + JSON.stringify(edit) + ']}',
    'private material', raw(), raw(...Array(13).fill(edit)), JSON.stringify({ edits: [edit], extra: true }),
    raw({ ...edit, extra: 'private' }), raw({ ...edit, file: '__proto__' }),
    raw({ ...edit, replace: null }), raw({ ...edit, replace: 'x\0' }), raw({ ...edit, replace: '\ud800' }),
    raw(edit, edit), raw(edit, { ...edit, find: 'ave' }), raw({ ...edit, replace: 'Save' }),
    raw({ ...edit, find: 'Sa', replace: 'S' }, { ...edit, find: 've', replace: 'ave' }),
    ...['', ' ', 'save', 'S.*e', 'button', files.html, files.html.slice(1)].map(find => raw({ ...edit, find })),
  ]) assert.throws(() => applyRepair(files, input), invalid)
  assert.throws(() => applyRepair({ ...files, html: 'aaa other text' }, raw({ ...edit, find: 'aa' })), invalid)
  assert.ok(files.html.includes('Save'))
})

test('bounds aggregate coverage, expansion and final shared source size', () => {
  const change = (find: string, size: number) => ({ ...edit, find, replace: 'x'.repeat(size) })
  assert.throws(() => applyRepair(files, raw(change('Save', 8001))), invalid)
  assert.throws(() => applyRepair(files, raw(change('Save', 8000), change('desk', 8000), change('</main>', 8000))), invalid)
  assert.throws(() => applyRepair(files, raw(change(files.html.slice(0, 15), 1), change(files.html.slice(-15), 1))), invalid)
  const full = { ...files, css: 'x'.repeat(MAX_SOURCE - files.html.length - files.js.length) }
  assert.throws(() => applyRepair(full, raw(edit)), invalid)
})
