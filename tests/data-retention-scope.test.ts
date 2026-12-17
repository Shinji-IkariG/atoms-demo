import assert from 'node:assert/strict'
import test from 'node:test'
import { productDepth } from '../bridge/product-depth.ts'
import { resolvedScope } from '../bridge/resolved-scope.ts'

function revision(original: string, details: string, feedback: string) {
  const plan = original + '\n' + details + '\n请优先采纳我的反馈：' + feedback
  return { kind: 'build' as const, original, instruction: original, current: null, plan }
}

for (const [original, details, feedback] of [
  ['做器材租赁工作台，订单、库存和结算联动。',
    '模块分工 · 订单\n模块分工 · 库存\n模块分工 · 结算\n验收 · 归还回补库存\n验收 · 结算退押金',
    '只保留最近 50 条操作日志'],
  ['做期刊编辑工作台，选题、审稿和排期联动。',
    '模块分工 · 选题\n模块分工 · 审稿\n模块分工 · 排期\n验收 · 通过审稿后才能排期\n验收 · 撤稿释放档期',
    '仅保留最新十条记录'],
] as const) {
  test('按条数限制记录仍保留已批准的模块和验收 · ' + feedback, () => {
    const brief = revision(original, details, feedback)
    const scope = resolvedScope(brief)
    assert.equal(productDepth(brief), 'platform')
    for (const line of details.split('\n')) assert.ok(scope.text.includes(line), line)
    assert.ok(scope.text.includes(feedback))
    const reduced = revision(original, details, feedback + '。最终只做登记单页')
    assert.equal(productDepth(reduced), 'focused')
    assert.doesNotMatch(resolvedScope(reduced).text, /模块分工|验收/)
  })
}

test('按条数保留记录不扩展短单页', () => {
  const brief = revision('做一个计时单页', '记录用时', '只保留最近10条记录')
  assert.equal(productDepth(brief), 'focused')
  assert.match(resolvedScope(brief).text, /记录用时/)
})

test('明确只保留记录列表时仍缩减范围', () => {
  const brief = revision('做编辑工作台', '审稿和排期联动', '只保留最近10条记录列表')
  assert.equal(resolvedScope(brief).focused, true)
  assert.doesNotMatch(resolvedScope(brief).text, /审稿|排期/)
})

const rental = '做器材租赁工作台，订单、库存和结算联动。'
const scenarios = '模块分工 · 订单\n模块分工 · 库存\n模块分工 · 结算\n验收 · 归还回补库存\n验收 · 结算退押金'

for (const feedback of [
  '只留最近50条日志', '仅保留最近的50条日志', '只保留最近50条审计日志',
  '只保留最近50条日志即可', '只保留最近50条日志.', 'Only keep the last 50 logs.',
  'Only keep the latest 50 records', '只剩 5 条库存时提醒', '只保留最近50条日志，只剩 5 条库存时提醒',
  '只剩 5 条库存时显示补货列表', '只保留最近50条日志，不需要导出',
]) {
  test('数据限制或局部条件保留租赁流程 · ' + feedback, () => {
    const brief = revision(rental, scenarios, feedback)
    const scope = resolvedScope(brief)
    assert.equal(scope.focused, false)
    for (const line of scenarios.split('\n')) assert.ok(scope.text.includes(line), line)
    assert.equal(productDepth(brief), 'platform')
  })
}

for (const [feedback, target] of [
  ['只保留最近50条日志，最终只剩列表', '列表'],
  ['只保留最近50条日志，不需要其他模块', '最近50条日志'],
  ['只保留最近50条日志，其他模块全部去掉', '最近50条日志'],
  ['只保留最近50条日志，其他功能全部删除', '最近50条日志'],
  ['最终只剩日志列表', '日志列表'],
  ['只保留最近30天的日志列表', '日志列表'],
  ['Only keep the last 50 days of logs list', 'logs list'],
  ['Keep only the log list', 'log list'],
] as const) {
  test('明确缩减产品范围时移除旧模块与验收 · ' + feedback, () => {
    const brief = revision(rental, scenarios, feedback)
    const scope = resolvedScope(brief)
    assert.equal(scope.focused, true)
    assert.ok(scope.text.includes(target))
    assert.doesNotMatch(scope.text, /模块分工|验收|租赁/)
    assert.equal(productDepth(brief), 'focused')
  })
}
