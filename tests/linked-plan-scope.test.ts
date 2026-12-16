import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'

for (const [instruction, partial, success, failure] of [
  ['仓库间调拨货物', '出库减少', '甲仓从8到5，乙仓从2到5，总数仍为10', '库存不足时两仓仍为8和2'],
  ['在两个项目间调剂预算', '原项目扣款', '甲从90到70，乙从10到30，总额仍为100', '超额时两项仍为90和10'],
  ['预约诊室时段', '生成预约', '预约从0到1，诊室从空闲到占用', '重复预约被拒，仍为1条且占用不变'],
  ['预订剧院座位', '生成订单', '订单从0到1，座位从可售到已订', '同场同座再订失败，仍为1单且座位已订'],
] as const) {
  test(`linked review repairs one-sided checks for ${instruction}`, async () => {
    const draft = { title: instruction, notes: '核对流程', blueprint: {
      goal: instruction, steps: ['选择', '确认', '查看结果'], storage: '本地保存',
      checks: [partial, '显示成功'], limits: [], questions: [],
      architecture: { audience: '使用者', modules: ['选择', '确认', '结果'], flow: '选择后确认', recovery: '保留输入', ai: null },
    } }
    const phases: string[] = []
    const result = await designProduct({ kind: 'plan', instruction, original: instruction, current: null },
      async (prompt, _schema, _effort, phase) => {
        phases.push(phase)
        if (phase === 'discovery') {
          assert.doesNotMatch(prompt, /first-release checks/)
          return JSON.stringify({ ...draft, shape: 'linked' })
        }
        const rules = prompt.slice(0, prompt.lastIndexOf('\n'))
        assert.match(rules, /one action changing both sides/)
        assert.match(rules, /transfers.*equal loss and gain.*total unchanged/)
        assert.match(rules, /bookings.*occupancy.*reject double booking/)
        assert.match(rules, /failure.*neither side changed/)
        return JSON.stringify({ ...draft, blueprint: { ...draft.blueprint, checks: [success, failure] } })
      })
    assert.deepEqual(phases, ['discovery', 'design'])
    assert.deepEqual(result.blueprint?.checks, [success, failure])
  })
}

test('single edits skip review and platform review omits linked guidance', async () => {
  for (const shape of ['focused', 'platform']) {
    const instruction = '改标题颜色'
    const phases: string[] = []
    await designProduct({ kind: 'plan', instruction, original: instruction, current: null },
      async (prompt, _schema, _effort, phase) => {
        phases.push(phase)
        assert.doesNotMatch(prompt, /equal loss and gain|reject double booking/)
        const draft = { title: instruction, notes: '调整颜色', blueprint: {
          goal: instruction, steps: ['选择颜色'], storage: '保存颜色', checks: ['标题变色'], limits: [], questions: [],
          architecture: { audience: '使用者', modules: ['标题'], flow: '选择颜色', recovery: '保留原色', ai: null },
        } }
        return JSON.stringify(phase === 'discovery' ? { ...draft, shape } : draft)
      })
    assert.deepEqual(phases, shape === 'focused' ? ['discovery'] : ['discovery', 'design'])
  }
})
