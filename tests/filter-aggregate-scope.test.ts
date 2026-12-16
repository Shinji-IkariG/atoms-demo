import assert from 'node:assert/strict'
import test from 'node:test'
import { designFidelity } from '../bridge/design-fidelity.ts'
import type { Blueprint } from '../shared/intent.ts'
import { dropsCollectionRequirement } from '../bridge/collection-coverage.ts'
import { resolvedScope } from '../bridge/resolved-scope.ts'

function missing(instruction: string, ...steps: string[]) {
  const { text } = resolvedScope({ kind: 'plan', original: instruction, current: null, instruction })
  const draft: Blueprint = {
    goal: instruction, steps: ['新增记录', ...steps], storage: '保存历史记录和日期',
    checks: ['按日期排序', '展示全部合计'], limits: [instruction], questions: [],
    architecture: { audience: '个人', modules: ['历史列表', '目录筛选', '统计面板'],
      flow: '登记→查看历史→查看总数', recovery: '失败重试', ai: null },
  }
  return dropsCollectionRequirement(instruction, text, draft)
}

const cases: [string, string][] = [
  ['记账，按类别筛选历史流水', '历史账目按分类过滤'],
  ['运动日志，历史记录按项目过滤', '按运动类型筛选日志'],
  ['阅读清单，按作者检索往期书目', '历史书目按作者筛选'],
  ['收藏夹，过滤已归档条目', '筛选过往收藏'],
  ['Journal, filter past records by tag', 'Filter history by label'],
  ['能耗记录，按日分组汇总用量', '每天用量合计'],
  ['骑行，按天统计里程', '按日期求和公里数'],
  ['收支表，每日支出总额', '逐日汇总花费'],
  ['打卡，按日期分组计数', '每天打卡总数'],
  ['Timer, sum duration by day', 'Daily totals in minutes'],
]
for (const [request, equivalent] of cases) {
  test(request, () => {
    assert.equal(missing(request), true)
    assert.equal(missing(request, equivalent), false)
  })
}

test('each requested operation must survive independently', () => {
  const request = '筛选历史记录，按日汇总'
  assert.equal(missing(request, '每日统计'), true)
  assert.equal(missing(request, '过滤过往记录'), true)
  assert.equal(missing(request, '过滤过往记录', '每日统计'), false)
  assert.equal(missing(request, '不支持历史筛选', '不提供每日统计'), true)
  assert.equal(missing(request + '。只保留计算器'), false)
  assert.equal(missing(request + '。取消过滤，去掉每日统计'), false)
})

test('light tools and unanswered choices need no extra review', () => {
  for (const input of ['换算单位', '每日提醒并显示总数', '按日期排序并展示合计', '按日历排期', '每日提醒，统计全部次数', '历史记录按日期排序',
    '筛选颜色，显示历史', '是否筛选历史？', '不要按日汇总', '只做倒计时']) {
    assert.equal(missing(input), false, input)
  }
})

test('the review gate treats a date sort and running total differently from daily subtotals', () => {
  const instruction = '管理周转箱，登记借还记录，筛选历史记录，按日汇总'
  const request = { kind:'plan' as const, original:instruction, instruction, current:null }
  const partial: Blueprint = {
    goal: instruction, steps: ['登记借还记录', '筛选历史记录', '按日期排序'], storage: '保存借还记录',
    checks: ['查看借还记录合计', '查看历史筛选结果'], limits: [], questions: [],
    architecture: { audience:'周转箱管理员', modules:['借还登记', '历史记录', '汇总'],
      flow:'登记借还记录并筛选历史记录', ai:null, recovery:'检查后重新提交' },
  }
  const full = { ...partial, checks: ['查看每日借还记录合计', '查看历史筛选结果'] }
  const result = designFidelity(request, full, true)
  assert.equal(designFidelity(request, partial, true)?.review, true)
  assert.equal(result?.review, false)
  assert.equal(result?.retainDraft(partial), true)
  assert.equal(designFidelity(request, partial, true)?.retainDraft(full), false)
  assert.equal(designFidelity(request, partial, false)?.review, false)
})
