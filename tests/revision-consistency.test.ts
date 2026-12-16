import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'
import { createProduct } from '../bridge/product.ts'
import { agentBuild } from '../shared/contracts.ts'

test('build and successive edit contracts preserve legacy data and permit explicit migration', async () => {
  const original = '收藏索引'
  const build = promptFor({ kind: 'build', original, instruction: original, current: null })
  assert.match(build, /shared across versions/)
  assert.match(build, /Read existing records before updates and retain unknown fields/)

  const initial = "const state = window.appStore.get('index', { items: [], archived: false })"
  let current = {
    html: '<button id="save">保存</button><output></output>',
    css: 'button { color: teal }' + ' '.repeat(28000),
    js: `const READ = 'index', SAVE = READ
${initial}
function save(next) {
  const latest = window.appStore.get(READ, state)
  return window.appStore.set(SAVE, { ...latest, ...next })
}
document.querySelector('output').textContent = state.items.length`,
  }
  const extended = `const state = { tags: [], ...window.appStore.get('index', { items: [], archived: false, tags: [] }) }`
  for (const [plan, find, replace] of [
    ['保留归档字段，增加标签默认值', initial, extended],
    ['归档字段改名为 hidden，兼容旧版', extended,
      "const old = window.appStore.get('index', { items: [] })\nconst state = { tags: [], ...old, hidden: old.hidden ?? old.archived ?? false }"],
  ] as const) {
    const phases: string[] = []
    const result = await createProduct({ kind: 'build', original, instruction: '调整数据结构', plan, current },
      async (prompt, schema, _effort, phase) => {
        phases.push(phase)
        if (phase === 'review') return '{"issues":[]}'
        assert.match(prompt, /No live data supplied/)
        assert.match(prompt, /Migrate explicit changes compatibly.*missing defaults only/)
        assert.match(prompt, /Before each save merge edits into fresh window\.appStore\.get.*stop on conflicting concurrent edits/)
        assert.match(prompt, /Restore after reopen.*deduplicate retries by stable ID/)
        const context = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1))
        assert.deepEqual(context.previousFiles, current)
        assert.equal(context.approvedPlan, plan)
        assert.deepEqual(context.sourceHints.readKeys, ['index'])
        assert.deepEqual(context.sourceHints.readVariables, ['READ'])
        assert.deepEqual(context.sourceHints.writeVariables, ['SAVE'])
        assert.deepEqual(context.sourceHints.fallbackFields, find === initial ? ['items', 'archived'] : ['items', 'archived', 'tags'])
        assert.ok((schema as { required: string[] }).required.includes('patch'))
        return JSON.stringify({
          title: original, notes: plan, scenario: null,
          blueprint: { goal: original, steps: ['保存'], storage: '索引', checks: ['恢复'],
            questions: [], limits: [], architecture: { audience: '收藏者', modules: ['索引'], flow: '保存', recovery: '重试', ai: null } },
          patch: { edits: [{ file: 'js', find, replace }] },
        })
      }, new AbortController().signal)
    assert.deepEqual(phases, ['compose', 'review'])
    const next = agentBuild.parse(result).files
    assert.deepEqual(next, { ...current, js: current.js.replace(find, replace) })
    current = next
  }
})
