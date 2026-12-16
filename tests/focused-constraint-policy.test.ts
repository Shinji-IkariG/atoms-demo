import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'
import { ReviewBudgetExceeded } from '../bridge/review-budget.ts'
import { incompleteDesign } from '../shared/review-notice.ts'

const cases: [string, string, boolean, boolean][] = [
  ['只做记账工具，单笔金额上限500元', '单笔金额上限800元', false, true],
  ['Only build an expense form, amount must not exceed $50', 'Enter and save a note', false, true],
  ['只做签到表，重复签到仍然有效', '拒绝重复签到', false, true],
  ['Only build a tally, duplicate entries count twice', 'Ignore duplicate entries', false, true],
  ['只做便签，关闭 AI', '生成摘要', true, true],
  ['Only build a text pad, no AI', 'Draft a note', true, true],
  ['只做报名表，禁止重复报名', '允许重复报名', false, true],
  ['Only build a log, reject duplicates', 'Allow duplicates', false, true],
  ['只做记账工具，单笔金额上限500元', '单笔最多500元', false, false],
  ['Only build an expense form, amount must not exceed $50', 'Amount is at most $50', false, false],
  ['只做签到表，重复签到仍然有效', '重复签到也算有效', false, false],
  ['Only build a tally, duplicate entries count twice', 'Count duplicates twice', false, false],
  ['只做便签，禁用 AI', '手写便签', false, false],
  ['Only build a text pad, no AI', 'Edit locally', false, false],
  ['单页计数器，最多12次', '点击计数', false, false],
  ['Only build a timer for 25 minutes', 'Start timer', false, false],
]

async function simulate(instruction:string, check:string, ai:boolean, exhausted=false) {
  const phases:string[] = []
  const result = await designProduct({ kind:'plan', instruction, original:instruction, current:null }, async (_, _schema, effort, phase) => {
    phases.push(phase)
    if (phase === 'design') {
      assert.equal(effort, 'medium')
      if (exhausted) throw new ReviewBudgetExceeded()
    }
    const blueprint = { goal:instruction, steps:['Edit'], checks:[check], storage:'Local', questions:[], limits:[],
      architecture:{ audience:'Individual', modules:['Editor'], flow:'Save', recovery:'Retry',
        ai:ai ? { purpose:'Draft', input:'Text', output:'Summary' } : null } }
    return JSON.stringify({ title:phase, notes:'Review', blueprint, ...(phase === 'discovery' ? { shape:'focused' } : {}) })
  })
  return { phases, result }
}

for (const [instruction, check, ai, review] of cases) {
  test(instruction + ' / ' + check, async () => {
    const { phases } = await simulate(instruction, check, ai)
    assert.deepEqual(phases, review ? ['discovery','design'] : ['discovery'])
  })
}

test('预算不足保留初稿并提示未完成复核', async () => {
  const { result } = await simulate('只做便签，关闭 AI', '生成摘要', true, true)
  assert.equal(result.title, 'discovery')
  assert.ok(result.notes.includes(incompleteDesign))
})

test('无关数量和已撤回的约束不增加调用', async () => {
  for (const instruction of [
    '只做金额记录，最多显示12条',
    '只做元素表，最多12行',
    '单笔金额上限500元。只做计数器',
    '只做签到表，禁止重复报名。去掉禁止重复报名',
  ]) assert.deepEqual((await simulate(instruction, 'Save', false)).phases, ['discovery'])
})
