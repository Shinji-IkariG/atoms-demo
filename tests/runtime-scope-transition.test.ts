import assert from 'node:assert/strict'
import test from 'node:test'
import { designProduct } from '../bridge/product-design.ts'
import { approvedMode } from '../server/approved-mode.ts'
import { planText, type Blueprint } from '../shared/intent.ts'
import { feedbackLabel, revisionRequest } from '../web/src/revision.ts'

const page = '用AI生成一个展览网站。静态介绍页展示一次写好的展签。'
const writer = '每次更换展品资料后，点击按钮让AI生成新的展签，允许编辑。'
const extract = '模型根据自己选中的资料提取展品年代。'
const sort = '预置展签模板按年代排序，使用本地逻辑，禁用AI。'

function proposal(flow: string, output?: string): Blueprint {
  return {
    goal: '展签展示', steps: [flow], checks: ['查看展签'], storage: '本地', limits: [], questions: [],
    architecture: {
      audience: '个人', modules: ['展签'], flow, recovery: '保留原稿',
      ai: output ? { purpose: flow, input: '所选展品资料', output } : null,
    },
  }
}

const staticPage = proposal('浏览固定展签')
const generator = proposal('按资料起草展签', '可编辑展签')
const extraction = proposal('提取年代', '年代')
const templates = proposal('按年代排列模板')

async function replan(original: string, instruction: string, draft: Blueprint, review: Blueprint, shape: 'focused' | 'platform' = 'focused') {
  const brief = { kind: 'plan' as const, original, instruction, current: null }
  const phases: string[] = []
  const result = await designProduct(brief, async (prompt, _schema, _effort, phase) => {
    phases.push(phase)
    const payload = JSON.parse(prompt.trimEnd().split('\n').at(-1)!)
    const plan = { title: '展签', notes: '核对展签' }
    if (phase === 'discovery') {
      assert.equal(payload.projectGoal, original)
      assert.equal(payload.request, instruction)
      return JSON.stringify({ ...plan, shape, blueprint: draft })
    }
    assert.deepEqual(payload.brief, brief)
    assert.deepEqual(payload.draft.blueprint, draft)
    return JSON.stringify({ ...plan, blueprint: review })
  })
  assert.deepEqual(phases, ['discovery', 'design'])
  return result.blueprint
}

for (const [original, instruction, stale, expected] of [
  [page, writer, staticPage, generator],
  [writer, page, generator, staticPage],
  [sort, extract, templates, extraction],
  [extract, sort, extraction, templates],
] as const) {
  test('重拟时复核沿用旧处理方式的草案 · ' + instruction, async () => {
    assert.deepEqual(await replan(original, instruction, stale, expected), expected)
  })
}

test('已批准的手写方案改用模型时保留先前拒绝的发布范围，须重新确认处理方式', async () => {
  const manual = { ...proposal('手写展签'), limits: ['不自动发布'] }
  const approved = planText(manual)
  const edited = approved + '\n' + feedbackLabel + writer
  assert.equal(approvedMode(manual, approved), false)
  assert.equal(approvedMode(manual, edited), undefined)
  const revised = { ...generator, limits: manual.limits }
  const result = await replan('手写展签并自动发布', revisionRequest(edited), manual, revised)
  assert.deepEqual(result, revised)
  assert.equal(approvedMode(result, planText(result)), true)
})

test('拒绝模型后只调整排序，复核不能恢复原先的模型提取', async () => {
  const instruction = revisionRequest([planText(templates), feedbackLabel + '模板按年代倒序排列。'].join('\n'))
  const sorted = proposal('模板按年代倒序排列')
  // 复杂度判断触发独立复核，即使首稿已遵守本地处理限制。
  const result = await replan(extract, instruction, sorted, extraction, 'platform')
  assert.deepEqual(result, sorted)
})
