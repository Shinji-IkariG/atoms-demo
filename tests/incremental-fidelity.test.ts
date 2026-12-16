import assert from 'node:assert/strict'
import test from 'node:test'
import { incrementalPrompt } from '../bridge/incremental.ts'
import type { AgentBrief } from '../shared/contracts.ts'

function edit(js: string, instruction: string, options: Partial<AgentBrief> = {}) {
  const current = { html: '<main></main>', css: '', js, values: { data: 'RUNTIME_ONLY' } }
  const input = { kind: 'build' as const, original: '工具', instruction, current, ...options,
    records: ['RUNTIME_ONLY'] }
  const prompt = incrementalPrompt(input)
  assert.doesNotMatch(prompt, /RUNTIME_ONLY/)
  const split = prompt.lastIndexOf('\n')
  const context = JSON.parse(prompt.slice(split + 1))
  assert.equal(context.previousFiles.js, js)
  return { rules: prompt.slice(0, split), context }
}

test('tide log keeps shared readings and historical fields across views', () => {
  const { context, rules } = edit(`
    const log = window.appStore.get('tide.v2', { stations: [], readings: [], 'past': [], unit: 'cm' })
    function commit(next) { if (window.appStore.set('tide.v2', next)) render(next) }
    // appStore.set('unused', {})
    const example = "appStore.get('decoy')"
  `, '增加各站的月度汇总')
  assert.deepEqual(context.sourceHints, {
    readKeys: ['tide.v2'], writeKeys: ['tide.v2'], fallbackFields: ['stations', 'readings', 'past', 'unit'],
  })
  assert.match(rules, /stable IDs and links/)
  assert.match(rules, /refresh affected totals and views after commit/)
  assert.match(rules, /storage keys, schema and unknown fields on state and records/)
  assert.match(rules, /missing defaults only/)
})

test('loom pattern selection keeps peer interactions and undo bindings', () => {
  const { context, rules } = edit(`
    const KEY = 'loom'
    const draft = appStore.get(KEY, { rows: [], undo: [], redo: [] })
    grid.addEventListener('keydown', move)
    back.onclick = revert
    save.onclick = () => appStore.set(KEY, draft)
  `, '加粗这个格子的边框', { selection: '#grid .cell:nth-child(3)' })
  assert.equal(context.selectedElement, '#grid .cell:nth-child(3)')
  assert.deepEqual(context.sourceHints.keyVariables, ['KEY'])
  assert.deepEqual(context.sourceHints.events.sort(), ['click', 'keydown'])
  assert.match(rules, /selectedElement edits to that instance/)
  assert.match(rules, /handlers, filters, history and undo\/redo/)
  assert.match(rules, /Undo only the intended change/)
})

test('specimen index allows deliberate replacement without duplicating the old control', () => {
  const plan = '用抽屉替换详情弹窗，保留索引筛选'
  const { context, rules } = edit("index.addEventListener('change', filter); open.onclick = showModal",
    '调整标本详情', { plan, original: '弹窗展示标本' })
  assert.equal(context.approvedPlan, plan)
  assert.match(rules, /approvedPlan overrides request/)
  assert.match(rules, /Replace only explicitly superseded behavior\. Don't keep duplicate controls/)
  assert.ok(context.sourceHints.events.includes('change'))
})

test('hints stay bounded, omit fallback values and tolerate incomplete manual edits', () => {
  const js = Array.from({ length: 100 }, (_, i) =>
    `appStore.get('k${i}', { field${i}: 'source-only' })`).join('\n')
  const { context } = edit(js, '排序')
  assert.equal(context.sourceHints.readKeys.length, 5)
  assert.equal(context.sourceHints.fallbackFields.length, 5)
  assert.equal(JSON.stringify(context).split('source-only').length, 101)
  assert.equal(edit(js + '\nconst x =', '修复').context.sourceHints, undefined)
})
