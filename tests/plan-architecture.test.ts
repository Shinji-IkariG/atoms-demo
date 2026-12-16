import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'
import { planText } from '../shared/intent.ts'

const cases = [
  {
    goal: '柜台管理系统按商品订单扣减库存并同步销售记录',
    modules: ['柜台录单人选择商品', '库存页供核对人查余量', '销售页供录单人核对订单'],
    steps: ['选择商品甲', '提交两件订单', '核对库存与销售记录'],
    storage: '按商品编号关联库存和订单，保存成交记录',
    checks: ['售出甲两件，库存页甲从五件变三件，销售页新增一单', '再售四件被拒，余量仍为三件'],
    recovery: '缺货保留订单输入，改为三件重试只扣一次',
  },
  {
    goal: '多站点排班工作台联动预约和出勤名单',
    modules: ['预约页供登记人选站点', '排班页供安排人调班', '出勤页供登记人核对名单'],
    steps: ['登记甲站预约', '将预约调至晚班', '按站点查看出勤名单'],
    storage: '按站点和班次保存预约及出勤记录',
    checks: ['甲站调班后出勤页早班少一人、晚班多一人，乙站不变', '晚班满员时预约仍在早班'],
    recovery: '满员时保留所选班次，改选空班重试，名单只增加一次',
  },
  {
    goal: '审核工作台按日期和状态筛选报表，联动退回记录',
    modules: ['提交页供填写人送审', '审核页供审核人退回记录', '报表页供填写人按日期和状态查数量'],
    steps: ['提交当天记录', '填写原因并退回', '筛选当天退回记录'],
    storage: '按记录编号保存日期、审核状态和退回原因',
    checks: ['退回一条后报表页当天退回数从零变一，昨天不变', '原因空白时仍待审，退回数不变'],
    recovery: '原因缺失时保留选择，补填重试只计一次',
  },
]

for (const { goal, modules, steps, storage, checks, recovery } of cases) {
  test(goal, async () => {
    const brief = { kind: 'plan', original: goal, instruction: goal, current: null } as const
    const architecture = { audience: '经办与核对人员', modules, flow: steps.join(' → '), ai: null, recovery }
    const blueprint = { goal, steps, storage, checks, architecture, limits: [], questions: [] }
    const complete = { title: '联动核对', notes: '请核对流程', blueprint }
    const broken = { ...complete, blueprint: { ...blueprint, checks: ['显示成功提示'],
      architecture: { ...architecture, flow: '提交即成功', recovery: '刷新页面' } } }

    for (const draft of [broken, complete]) {
      const phases: string[] = []
      const result = await designProduct(brief, async (prompt, _schema, _effort, phase) => {
        phases.push(phase)
        const context = JSON.parse(prompt.split('\n').at(-1)!)
        if (phase === 'discovery') {
          assert.equal(context.request, goal)
          assert.match(prompt, /actor, action and shared record in each module/)
          assert.match(prompt, /before\/after values in the receiving view under the relevant filters/)
          assert.match(prompt, /blocked action check.*unchanged.*input remains.*retry/)
          return JSON.stringify({ ...draft, shape: 'focused' })
        }
        assert.deepEqual(context, { brief, draft: broken })
        assert.match(prompt, /who acts where.*shared record before\/after/)
        assert.match(prompt, /retained input and last valid state.*retry without duplicate effects/)
        return JSON.stringify(complete)
      })
      assert.deepEqual(phases, draft === broken ? ['discovery', 'design'] : ['discovery'])
      assert.ok(result.blueprint)
      assert.equal(planText(result.blueprint), planText(blueprint))
    }
  })
}
