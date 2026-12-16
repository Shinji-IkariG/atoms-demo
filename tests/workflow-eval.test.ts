import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { evaluateWorkflow } from '../scripts/workflow-eval.ts'

const sample = {
  approved: [
    { goal: 'inventory', path: 'add', requiresReopen: true },
    { goal: 'inventory', path: 'filter', requiresReopen: false },
  ],
  blueprint: ['add', 'filter'],
  verification: [
    { path: 'add', desktop: 'ok', mobile: 'ok', reopen: 'ok' },
    { path: 'filter', desktop: 'ok', mobile: 'ok', reopen: 'not-run' },
  ],
  manual: [{ path: 'filter', outcome: 'ok' }, { path: 'add', outcome: 'ok' }],
  pending: [],
}

test('同一目标的两条路径按编号核对，仅要求保存路径重开', () => {
  assert.deepEqual(evaluateWorkflow(sample), { complete: true, verified: 2, total: 2, gaps: [] })
})

test('两个目标均核实重开', () => {
  assert.ok(evaluateWorkflow({
    ...sample,
    approved: [{ goal: 'catalog', path: 'filter', requiresReopen: true }, sample.approved[0]],
    verification: sample.verification.map(row => ({ ...row, reopen: 'ok' })),
  }).complete)
})

test('蓝图与人工结论不能替代执行', () => {
  const result = evaluateWorkflow({ ...sample, verification: [] })
  assert.equal(result.verified, 0)
  assert.match(result.gaps.join(), /inventory\/add 桌面验证未执行/)
  assert.equal(result.complete, false)
})

test('同一路径双端都通过仍不足，重复记录不能增加覆盖', () => {
  const one = { ...sample, approved: sample.approved.slice(0, 1), blueprint: ['add'],
    verification: sample.verification.slice(0, 1), manual: sample.manual.slice(1) }
  assert.equal(evaluateWorkflow(one).complete, false)
  assert.throws(() => evaluateWorkflow({ ...one, verification: [...one.verification, ...one.verification] }))
})

for (const [reason, change] of [
  ['蓝图未覆盖', { blueprint: ['filter'] }],
  ['待核实', { pending: ['sorting'] }],
  ['人工核实未执行', { manual: [] }],
  ['人工核实失败', { manual: sample.manual.map(row => ({ ...row, outcome: 'failed' })) }],
  ['重开未通过', { verification: sample.verification.map(row => ({ ...row, reopen: 'inconclusive' })) }],
  ['移动验证未执行', { verification: sample.verification.map(row => ({ ...row, mobile: 'not-run' })) }],
  ['未关联获批路径', { manual: [...sample.manual, { path: 'other', outcome: 'pending' }] }],
] as const) {
  test(reason, () => {
    const result = evaluateWorkflow({ ...sample, ...change })
    assert.equal(result.complete, false)
    assert.ok(result.gaps.some(gap => gap.includes(reason)))
  })
}

test('CLI 区分通过、缺项和无效输入，不回显原文', () => {
  const run = (input: string) => spawnSync(process.execPath, ['scripts/workflow-eval.ts'],
    { input, encoding: 'utf8', env: {} })
  assert.equal(run(JSON.stringify(sample)).status, 0)
  const partial = run(JSON.stringify({ ...sample, pending: ['sorting'] }))
  assert.equal(partial.status, 1)
  assert.match(partial.stdout, /待核实 sorting/)
  assert.doesNotMatch(partial.stdout, /完整通过/)
  for (const input of ['invalid-json', JSON.stringify({ ...sample, extra: 'invalid-json' })]) {
    const invalid = run(input)
    assert.equal(invalid.status, 2)
    assert.doesNotMatch(invalid.stdout + invalid.stderr, /invalid-json/)
  }
})
