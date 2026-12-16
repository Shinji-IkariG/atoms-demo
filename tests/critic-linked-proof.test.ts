import assert from 'node:assert/strict'
import test from 'node:test'
import { criticPrompt } from '../bridge/product-critic.ts'
import { createProduct } from '../bridge/product.ts'

function blueprint(goal: string) {
  return {
    goal, steps: [goal], storage: '内存', checks: [goal], questions: [], limits: [],
    architecture: { audience: '演示', modules: [goal], flow: goal, ai: null, recovery: '保留原值' },
  }
}

function brief(instruction: string) {
  return { kind: 'build' as const, original: instruction, instruction, current: null }
}

test('跨记录复核把两端数值和错误路径传给修复及复审', async () => {
  const request = brief('在同名记录之间转移数量，允许撤回，重复提交只生效一次')
  const js = `const rows = [{id:1,n:8},{id:2,n:3},{id:3,n:9}]
let selected = 1
document.querySelector('#switch').onclick = () => { selected = 2 }
document.querySelector('#move').onclick = () => {
  rows[0].n -= 2
  if (rows[0].n < 0) return
  rows[selected].n += 2
}
document.querySelector('#undo').onclick = () => { rows[selected].n -= 2 }`
  const files = { html: '<button id="move">转移</button><button id="switch">切换</button><button id="undo">撤回</button>', css: '', js }
  const issues = [
    ['calculation', '重复提交后为4/7', '同一操作重试后仍为6/5'],
    ['isolation', '切换后撤回误改第三行至7', '撤回两次仍为8/3，第三行保持9'],
    ['recovery', '从0/11转移失败后为-2/11', '先校验，失败保持0/11'],
  ].map(([risk, gap, change]) => ({ priority: 'must', checkpoint: 0, risk, gap, change }))
  const patch = { edits: [{ file: 'js', find: 'rows[0].n -= 2\n  if (rows[0].n < 0) return',
    replace: 'if (rows[0].n < 2) return\n  rows[0].n -= 2' }] }
  const replies = [{ title: '转移', notes: '演示', blueprint: blueprint(request.instruction), files, changesLinkedRecords: true }, { issues }, patch, { issues }]
  const phases: string[] = []
  const prompts: string[] = []
  await createProduct(request, async (prompt, _schema, _effort, phase) => {
    phases.push(phase)
    prompts.push(prompt)
    return JSON.stringify(replies.shift())
  }, new AbortController().signal)
  assert.deepEqual(phases, ['compose', 'review', 'repair', 'review'])
  for (const index of [1, 3]) {
    const rules = prompts[index]!.split('\n').slice(0, -1).join('\n')
    assert.match(rules, /both IDs and before\/after values/)
    assert.match(rules, /duplicate submission.*exactly once.*intended pair/)
    assert.match(rules, /Failure must leave both unchanged/)
    assert.match(rules, /undo.*original delta once.*later changes and other rows/)
    assert.match(rules, /gap cite the failing path.*change.*expected values on both sides/)
    assert.doesNotMatch(rules, /第三行/)
  }
  const data = (index: number) => JSON.parse(prompts[index]!.split('\n').at(-1)!)
  assert.deepEqual(data(2).issues.issues, issues)
  assert.deepEqual(data(3).evidence.followup, { before: files, blockers: issues })
  assert.match(data(3).candidate.files.js, /if \(rows\[0\].n < 2\)/)
})

test('普通展示仅生成一次，通用复核规则不超过原长度', async () => {
  const request = brief('展示一张静态介绍卡片')
  const phases: string[] = []
  await createProduct(request, async (_prompt, _schema, _effort, phase) => {
    phases.push(phase)
    return JSON.stringify({ blueprint: blueprint(request.instruction), title: '介绍', notes: '展示', files: { html: '<p>介绍</p>', css: '', js: '' } })
  }, new AbortController().signal)
  assert.deepEqual(phases, ['compose'])
  const rules = criticPrompt(request, {}, null).split('\n').slice(0, -1).join('\n')
  assert.ok(rules.length <= 4188)
  assert.match(rules, /Only for required cross-record changes/)
})
