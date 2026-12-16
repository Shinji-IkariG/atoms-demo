import assert from 'node:assert/strict'
import { test } from 'node:test'
import { promptFor, schemaFor } from '../bridge/prompt.ts'
import { agentBuild } from '../shared/contracts.ts'

const brief = { original: '制作清单', instruction: '添加完成按钮', current: null }
const build = {
  title: '清单', notes: '点击完成',
  files: { html: '<button id="done">完成</button>', css: '', js: '' },
  scenario: {
    name: '标记完成', reopen: { input: '', target: '' },
    steps: [
      { action: 'click', selector: '#done', value: '' },
      { action: 'contains', selector: '#done', value: '已完成' },
    ],
  },
}
const idea = { label: '筛选任务', instruction: '在清单上方添加只看未完成任务的开关。' }

test('build requires a strict suggestions array alongside files and scenario', () => {
  const schema = schemaFor('build')
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(schema.required.sort(), ['blueprint', 'files', 'notes', 'scenario', 'suggestions', 'title'])
  assert.deepEqual(schema.properties.suggestions, {
    type: 'array', maxItems: 2,
    items: {
      type: 'object', additionalProperties: false, required: ['label', 'instruction'],
      properties: { label: { type: 'string' }, instruction: { type: 'string' } },
    },
  })
})

test('only build asks for actionable offline follow-ups in the user language', () => {
  const plan = schemaFor('plan')
  assert.deepEqual(plan.required, ['title', 'notes', 'blueprint'])
  assert.equal('suggestions' in plan.properties, false)
  assert.doesNotMatch(promptFor({ ...brief, kind: 'plan' }), /suggestions/)
  const prompt = promptFor({ ...brief, kind: 'build' })
  const line = prompt.split('\n').find(value => value.startsWith('suggestions:'))
  assert.ok(line)
  for (const phrase of [
    'Prefer two', 'future improvements', "user's request", 'UI you just built', 'one or []',
    "user's language", '1–24', '1–240', 'repeat completed work', 'invent capabilities',
    'sending data out', 'publishing', 'payments', 'remote access',
  ]) assert.ok(line.includes(phrase), phrase)
  assert.match(prompt, /scenario\.reopen:/)
  assert.match(prompt, /window\.appStore/)
})

test('legacy builds and optional suggestions preserve files and reopen checks', () => {
  assert.deepEqual(agentBuild.parse(build), build)
  for (const suggestions of [null, [], [idea], [idea, { label: '撤销', instruction: '支持撤销完成操作。' }]]) {
    const output = { ...build, suggestions }
    assert.deepEqual(agentBuild.parse(output), output)
  }
  for (const suggestions of ['invalid', [idea, idea, idea], [{ ...idea, label: ' ' }],
    [{ ...idea, instruction: '字'.repeat(241) }], [idea, { label: '缺少需求' }]]) {
    assert.deepEqual(agentBuild.parse({ ...build, suggestions }), { ...build, suggestions: null })
  }
})
