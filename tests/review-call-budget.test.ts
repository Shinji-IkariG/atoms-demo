import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import { couldCompose, type Selection } from '../bridge/studio/selection.ts'
import { readComposition } from '../bridge/studio/compile.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const request = '按品牌维护文章和视频脚本，审核后进入日历。排期只需在本地显示。'
const brief = (text = request):AgentBrief => ({ original:text, instruction:text, plan:text, kind:'build', current:null })
const declined = { studio:null, topicsDesk:false }
const missingCalendar:Selection = { topicsDesk:false, studio:{
  title:'通告编辑部', subtitle:'手写稿件', entity:'品牌', focus:'活动报道', channels:['月刊'], topics:['社团活动'],
  formats:[{id:'article',label:'文章',hint:'内容',instruction:'写成文章'},
    {id:'script',label:'脚本',hint:'镜头',instruction:'写成脚本'}],
  ai:false, insights:false, calendar:false, accent:'#255538',
} }
const initial = reviewCases[1]!.candidate
const must = { issues:[{ priority:'must', risk:'isolation', checkpoint:1,
  gap:'private assessment', change:'private recommendation' }] }
const revisedHeading = "byId('heading').textContent = byId('client').value + ' · ' + byId('title').value"
const patch = { edits:[{ file:'js', find:"byId('heading').textContent = byId('title').value", replace:revisedHeading }] }
const clear = { issues:[] }
const reviewDeadline = JOB_TIMEOUT - 3_000 - 20_000

// Each synthetic response advances the budget clock independently of wall time.
function fixture(outputs:unknown[], elapsed:number[] = []) {
  const calls:BuildPhase[] = []
  const phases:BuildPhase[] = []
  const reviews:string[] = []
  const controller = new AbortController()
  let now = 0
  const budget = generationBudget(controller.signal, () => now)
  async function run(input = brief()) {
    const result = await createProduct(input, (prompt, _schema, _effort, stage) =>
      budget.run(stage, async () => {
        const index = calls.length
        calls.push(stage)
        if (stage === 'review') reviews.push(prompt)
        now += elapsed[index] ?? 0
        return JSON.stringify(outputs[index])
      }), budget.signal, stage => phases.push(stage))
    budget.check()
    assert.ok('files' in result)
    assert.equal(readComposition(result.files),null)
    return result
  }
  return { calls, phases, reviews, run }
}

test('连续两次选型遗漏后仍实施和复核，剩一次调用不启动无法再复核的修订', async () => {
  const f = fixture([missingCalendar,missingCalendar,initial,must,patch,clear])
  const result = await f.run()
  assert.deepEqual(f.calls,['design','repair','compose','review'])
  assert.deepEqual(f.phases,f.calls)
  assert.deepEqual(result.files,initial.files)
  assert.match(result.notes,/调用次数不足.*人工验收第 1 项.*相似记录.*同名稿件按客户区分/)
  assert.doesNotMatch(result.notes,/private|时间不足|已修订/)
})

test('简短的多体裁需求不适用工作台时，定制实现及修订各自获得独立复核', async () => {
  const input = brief('编辑文章和视频脚本，使用自定义双栏对照。')
  assert.ok(couldCompose(input))
  const f = fixture([declined,initial,must,patch,clear])
  const result = await f.run(input)
  assert.deepEqual(f.calls,['design','compose','review','repair','review'])
  assert.deepEqual(f.phases,f.calls)
  assert.ok(result.files.js.includes(revisedHeading))
  assert.deepEqual(f.reviews.map(prompt => prompt.includes(revisedHeading)),[false,true])
  assert.equal(result.notes,initial.notes)
})

test('选型回退后已用完可选时间，交付合法初稿时明确独立复核未完成', async () => {
  const f = fixture([declined,initial,must],[0,reviewDeadline])
  const result = await f.run(brief('编辑文章和视频脚本，使用自定义双栏对照。'))
  assert.deepEqual(f.calls,['design','compose'])
  assert.deepEqual(result.files,initial.files)
  assert.match(result.notes,/时间不足.*独立复核未完成/)
  assert.doesNotMatch(result.notes,/相似记录|已修订/)
})

test('第 5 次调用返回无效复核时，保留原稿和原问题，不采用未经复核的修订', async () => {
  const f = fixture([declined,initial,must,patch,{ bad:'private response' }])
  const result = await f.run()
  assert.deepEqual(f.calls,['design','compose','review','repair','review'])
  assert.deepEqual(result.files,initial.files)
  assert.match(result.notes,/待解决项.*人工验收第 1 项/)
  assert.doesNotMatch(result.notes,/private|已修订/)
})

test('剩余可选时间不足两轮时保留已知缺口，恰够两轮时才启动修订', async () => {
  for (const remaining of [19_999,20_000]) {
    const f = fixture([declined,initial,must,patch,clear], [0,0,reviewDeadline-remaining,10_000])
    const result = await f.run()
    if (remaining < 20_000) {
      assert.deepEqual(f.calls,['design','compose','review'])
      assert.deepEqual(result.files,initial.files)
      assert.match(result.notes,/时间不足.*人工验收第 1 项.*相似记录/)
    } else {
      assert.deepEqual(f.calls,['design','compose','review','repair','review'])
      assert.ok(result.files.js.includes(revisedHeading))
    }
  }
})

test('修订实际耗时侵占复查窗口时仍保留原稿，不把未复核的修订交给用户', async () => {
  const f = fixture([declined,initial,must,patch,clear],[0,0,reviewDeadline-20_000,10_001])
  const result = await f.run()
  assert.deepEqual(f.calls,['design','compose','review','repair'])
  assert.deepEqual(result.files,initial.files)
  assert.match(result.notes,/时间不足.*人工验收第 1 项/)
})

test('两次选型后，语法错误仍可用最后两轮修复并复核，超时仅交付有明确提醒的合法代码', async () => {
  const broken = { ...initial, files:{ ...initial.files, js:initial.files.js + '\nconst marker=;' } }
  const fix = { edits:[{ file:'js', find:'const marker=;', replace:'const marker=1;' }] }
  for (const late of [false,true]) {
    const f = fixture([missingCalendar,missingCalendar,broken,fix,clear],[0,0,late ? reviewDeadline : 0])
    const result = await f.run()
    assert.match(result.files.js,/const marker=1;/)
    assert.deepEqual(f.calls,late ? ['design','repair','compose','repair'] : ['design','repair','compose','repair','review'])
    if (late) assert.match(result.notes,/时间不足未完成独立复核/)
    else assert.equal(result.notes,initial.notes)
  }
})
