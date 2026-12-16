import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { planText } from '../shared/intent.ts'
import { createProduct } from '../bridge/product.ts'
import { compileStudio, readComposition } from '../bridge/studio/compile.ts'
import { coverageGaps } from '../bridge/studio/coverage.ts'
import { chooseStudio, couldCompose, type Selection } from '../bridge/studio/selection.ts'
import { studioCases } from './fixtures/studio-cases.ts'

const formats = [
  ['article', '文章'], ['script', '脚本'], ['graphic', '图文'], ['video', '定时文字分镜'], ['campaign', '营销计划'],
] as const
const base: Selection = {
  topicsDesk: true,
  studio: {
    title: '编辑室', subtitle: '从选题到交付', entity: '品牌', focus: '按品牌制作多种稿件',
    topics: ['读者提问'], channels: ['周刊'], ai: true, calendar: true, insights: false, accent: '#325643',
    formats: formats.map(([id, label]) => ({ id, label, hint: '注明来源', instruction: '依照材料起草' })),
  },
}
const current = compileStudio(base.studio, true)
const initial = (plan: string): AgentBrief => ({ kind: 'build', current: null, original: plan, instruction: plan, plan })
const change = (instruction: string): AgentBrief => ({ kind: 'build', current, original: base.studio.focus, instruction })
const candidate = (patch: Partial<Selection['studio']>, topicsDesk = true): Selection =>
  ({ topicsDesk, studio: { ...base.studio, ...patch } })
const altered = candidate({ accent: '#703323' })

test('改为按日期倒序不会解除对其余体裁、选题、观察和排期的保护', async () => {
  const withInsights = candidate({ insights: true })
  const brief = { ...change('改为按排期日期倒序显示，最晚的在前'), current: compileStudio(withInsights.studio, true) }
  const reduced = candidate({ formats: base.studio.formats.slice(0, 1) }, false)
  assert.deepEqual(coverageGaps(brief, reduced, withInsights).sort(), [
    'missing:campaign', 'missing:graphic', 'missing:insights', 'missing:script', 'missing:topicsDesk', 'missing:video',
  ])
  assert.equal(await chooseStudio(brief, async () => assert.fail('排序不需要一次配置选择'), withInsights), null)
  assert.equal(await chooseStudio(change('按排期倒序显示且其他不变'),
    async () => assert.fail('其他不变不代表保留原排序'), base), null)
  assert.deepEqual(coverageGaps(change('改为文章标题居中'), candidate({ calendar: false }), base), ['missing:calendar'])
})

test('删除记录不是移除体裁，操作超出配置时直接走代码编辑', async () => {
  for (const instruction of ['支持删除文章、脚本的单条草稿', '支持删除文章和脚本草稿', '可以批量删除选中的文章']) {
    const brief = change(instruction)
    assert.deepEqual(coverageGaps(brief, altered, base), [])
    const reduced = candidate({ formats: base.studio.formats.slice(2) })
    assert.deepEqual(coverageGaps(brief, reduced, base), ['missing:article', 'missing:script'])
    assert.equal(await chooseStudio(brief, async () => assert.fail('无需选择或修复配置'), base), null)
  }
  const removed = candidate({ formats: base.studio.formats.filter(x => x.id !== 'graphic') })
  assert.deepEqual(await chooseStudio(change('移除图文体裁，其他保留'), async () => JSON.stringify(removed), base), removed)
  assert.deepEqual(coverageGaps(change('支持删除单条排期'), candidate({ calendar: false }), base), ['missing:calendar'])
})

test('客户预约的提示文案和范围说明不触发创作平台，单一任务仍从通用实现开始', async () => {
  const plan = planText({
    goal: '车辆预约工作台', architecture: { audience: '客户', modules: ['车辆列表', '客户预约', '日历排期'],
      flow: '车辆选择到预约', ai: null, recovery: '冲突时重选' },
    steps: ['选择车辆', '提交预约', '成功后显示提示文案「预约成功」'],
    checks: ['同车同一时段不得重复预约'], storage: '车辆与预约', limits: [], questions: [],
  })
  for (const text of [plan, plan + '\n范围 · 不提供文章和视频脚本编辑。',
    plan + '\n需要文章、图文编辑工具吗？：不用', '品牌文案字数统计工作台', '为客户写一篇文章并保存',
    '按客户比较文章和脚本的字数，展示统计结果']) {
    const brief = initial(text)
    assert.equal(couldCompose(brief), false, text)
    assert.equal(await chooseStudio(brief, async () => assert.fail('不应浪费选择轮次')), null)
  }
  for (const entry of studioCases) {
    assert.equal(couldCompose({ ...initial(entry.approved), original: entry.input }), entry.fit, entry.label)
  }
})

test('五体裁品牌创作、审定排期、追加提及观察及仅改配色均保留快速组合路径', async () => {
  const plan = '按品牌运营 GEO 选题库，AI 起草文章、图文、视频脚本和营销计划，审核后加入日历排期。\n视频如何处理？：改为定时文字分镜预览'
  const observed = candidate({ insights: true })
  const phases: BuildPhase[] = []
  for (const [brief, next] of [
    [initial(plan), base], [change('追加提及观察'), observed], [change('只改配色为暖色'), altered],
  ] as const) {
    const result = await createProduct(brief, async (_prompt, _schema, _effort, phase) => {
      phases.push(phase)
      return JSON.stringify(next)
    }, new AbortController().signal)
    assert.ok('files' in result)
    assert.deepEqual(readComposition(result.files), next)
  }
  assert.deepEqual(phases, ['design', 'design', 'design'])
  for (const { id } of base.studio.formats) {
    const omitted = candidate({ formats: base.studio.formats.filter(f => f.id !== id) })
    assert.deepEqual(coverageGaps(initial(plan), omitted), ['missing:' + id])
  }
  assert.deepEqual(coverageGaps(initial(plan), candidate({ calendar: false })), ['missing:calendar'])
  assert.deepEqual(coverageGaps(change('追加提及观察'), altered, base), ['missing:insights'])
  assert.deepEqual(await chooseStudio(change('只改配色，排序保持不变'), async () => JSON.stringify(altered), base), altered)
})

test('后续明确升级可解除早前的单工具限制，配色调整不能解除，后续缩减仍生效', async () => {
  const single = '只做单篇文章\n请优先采纳我的反馈：'
  const expanded = single + '升级为品牌工作台，增加文章、脚本、排期'
  const next = candidate({ ai: false, formats: base.studio.formats.slice(0, 2) }, false)
  assert.equal(couldCompose(initial(single + '配色升级为暖色，给文章和脚本显示字数')), false)
  assert.equal(couldCompose(initial(expanded)), true)
  assert.deepEqual(await chooseStudio(initial(expanded), async () => JSON.stringify(next)), next)
  assert.equal(couldCompose(initial(expanded + '\n请优先采纳我的反馈：只保留日历')), false)
})
