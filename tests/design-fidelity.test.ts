import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { revisionRequest } from '../web/src/revision.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const original = '多品牌内容工作台。每次输入新资料后用 AI 起草文章、图文、视频脚本、定时文字分镜和营销计划。审核后按日历排期。'
const ai = { purpose: '依照新资料起草初稿', input: '用户核对的材料', output: '可修改的候选稿' }

function proposal(goal: string, modules: string[], steps: string[], checks: string[], mode: typeof ai | null = null): Blueprint {
  return { goal, steps, checks, questions: [], limits: [], storage: steps.join('，'),
    architecture: { audience: '运营人员', modules, flow: steps.join('→'), ai: mode, recovery: '失败后保留手写输入' } }
}
const short = proposal('按品牌手写文章和脚本', ['品牌档案', '创作中心', '内容库'],
  ['建立品牌', '手写文章和脚本', '审定后入库'], ['跨品牌稿件隔离', '重开稿件可编辑'])
const full = proposal('多品牌内容创作', ['品牌档案', '创作中心', '营销日历'],
  ['按品牌选资料', '分别编辑文章、图文、视频脚本、定时文字分镜和营销计划', '审定后按日历排期'],
  ['不同品牌的稿件相互隔离', '改期后只在新日期显示'], ai)
const manual = { ...full, architecture: { ...full.architecture!, ai: null } }

async function plan(instruction: string, drafts: Blueprint[], source = instruction, shape = 'platform') {
  const brief: AgentBrief = { kind: 'plan', original: source, current: null, instruction }
  const phases: BuildPhase[] = []
  const result = await designProduct(brief, async (_prompt, _schema, _effort, phase) => {
    const blueprint = drafts[phases.length]
    assert.ok(blueprint, '多余轮次 ' + phase)
    phases.push(phase)
    return JSON.stringify({ title: '可核对的初稿', notes: '请核对范围', blueprint,
      ...(phase === 'discovery' ? { shape } : {}) })
  })
  assert.deepEqual(phases, drafts.length === 1 ? ['discovery'] : ['discovery', 'design'])
  return result.blueprint
}

test('数量合格和复述原话不能掩盖交付物、AI 或排期缺失，复核只执行一次', async () => {
  for (const draft of [{ ...short, goal: original }, { ...short, architecture: { ...short.architecture!, ai } }, manual]) {
    assert.deepEqual(await plan(original, [draft, full]), full)
  }
  assert.deepEqual(await plan(original, [short, short]), short)
})

test('完整五体裁和近义表述直接提交用户审阅，不因零散词差异复核', async () => {
  assert.deepEqual(await plan(original, [full]), full)
  const geo = '给内容团队建立多品牌 GEO 创作工作台。能手工编辑文章、图文、脚本、定时文字分镜和营销计划，逐次确认后请求 AI 草拟。审定后安排日历待办。'
  assert.deepEqual(await plan(geo, [full]), full)
  assert.deepEqual(await plan(geo + '取消 AI 请求后保留原稿，排期仅手工完成。', [full]), full)
  const shop = proposal('小店后台', ['商品', '库存', '订单'],
    ['录入商品', '提交订单', '扣减库存'], ['库存不足拒绝提交', '撤销后结存恢复'])
  const request = '库存、商品与订单联动的店铺管理工作台'
  assert.deepEqual(await plan(request, [shop]), shop)
  const handoff = { ...reviewCases[3]!.candidate.blueprint!, steps: ['登记', '处理', '完成'],
    architecture: { ...reviewCases[3]!.candidate.blueprint!.architecture!, modules: ['登记', '派发', '关闭'] } }
  assert.deepEqual(await plan(request, [handoff, shop]), shop)
})

test('更长的复核稿若抹去容量、取消后的候补递补和签到资格，应保留最初方案', async () => {
  const request = '做读书会报名工作台。每场限6人，满员后按顺序候补，取消正选后最早候补转正，只有正选可以签到。'
  const first = proposal('读书会报名工作台', ['活动报名', '候补和签到'],
    ['每场限6人，满员后按顺序候补', '取消正选后最早候补转正', '只有正选可以签到'],
    ['第七人进入候补', '正选退出后最早候补转正'])
  const reduced = proposal(request, ['活动管理', '报名名单', '签到'], ['新建活动', '添加报名者', '点击签到'],
    ['重开可见报名名单', '已签到不能重复签到'])
  assert.deepEqual(await plan(request, [first, reduced]), first)
  const improved = { ...first, architecture: { ...first.architecture!, modules: ['活动', '报名及候补', '签到'] } }
  assert.deepEqual(await plan(request, [first, improved]), improved)
})

test('重新拟定采用编辑后的正文、所选答案及最后反馈，不复活已删范围和 AI', async () => {
  for (const [instruction, expected] of [
    [revisionRequest(planText(full) + '\n要 AI 起草还是手工？：仅手工'), manual],
    [revisionRequest(planText(full) + '\n请优先采纳我的反馈：取消 AI，全部手写'), manual],
    [original + '\n请优先采纳我的反馈：改为手写文章和脚本', short],
    [original + '\n请优先采纳我的反馈：取消 AI，去掉图文、定时文字分镜和营销计划，去掉日历排期。', short],
    [revisionRequest('仅以以下范围为准，未保留的要求已取消，改写项替代原要求。\n1. 按品牌写文章和脚本\n验收 · 审定入库'), short],
  ] as const) {
    assert.deepEqual(await plan(instruction, [expected], original), expected)
  }
  const single = proposal('文章计数', ['统计'], ['输入正文'], ['修改后字数同步更新'])
  assert.deepEqual(await plan(original + '\n请优先采纳我的反馈：只做单篇文章字数统计', [single], original, 'focused'), single)
})

test('明确的手工选择不可被复核改回 AI，也不能代替用户决定新的待确认项', async () => {
  const request = original + '\n请优先采纳我的反馈：不用 AI，仅手工'
  const thin = { ...manual, steps: ['手写并入库'] }
  assert.deepEqual(await plan(request, [thin, full]), thin)
  const clarified = { ...short, questions: [{ question: '如何处理视频？', choices: ['本地预演', '仅保留脚本'] }] }
  assert.deepEqual(await plan(original, [short, clarified]), clarified)
  assert.deepEqual(await plan(original, [clarified]), clarified)
})
