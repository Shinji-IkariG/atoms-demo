import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import { generationBudget } from '../bridge/review-budget.ts'
import { readComposition } from '../bridge/studio/compile.ts'
import { structureEvidence } from '../bridge/structure-audit.ts'
import { agentBrief, type AgentBrief, type BuildPhase } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const plan = '按客户编辑文章和视频脚本，发布渠道仅限周刊。'
const request = { original:'使用月刊', instruction:plan, current:null }
const build = agentBrief.parse({ ...request, kind:'build', plan })
const seed = reviewCases[1]!.candidate
const draft = { ...seed, blueprint:{ ...seed.blueprint!, goal:plan } }
const decline = { studio:null, topicsDesk:false }
const blocker = { priority:'must', checkpoint:1, risk:'isolation', gap:'预览未区分客户', change:'显示客户名称' }
const optional = { ...blocker, priority:'should', risk:'outcome', checkpoint:0, gap:'标题过长', change:'允许折行' }
const assessment = { issues:[blocker,optional] }
const find = "byId('heading').textContent = byId('title').value"
const replace = "byId('heading').textContent = byId('client').value.trim() + ' · ' + byId('title').value"
const patch = { edits:[{ file:'js', find, replace }] }
const clear = { issues:[] }
const deadline = JOB_TIMEOUT - 3_000 - 20_000

// Capture notifications separately to verify ordering against admitted calls.
async function generate(input:AgentBrief, replies:unknown[], durations:number[] = []) {
  let now = 0
  const budget = generationBudget(new AbortController().signal, () => now)
  const trace:string[] = []
  const calls:{ phase:BuildPhase, prompt:string, schema:object, effort:string }[] = []
  const result = await createProduct(input, async (prompt,schema,effort,phase) => {
    trace.push('call ' + phase)
    const index = calls.length
    calls.push({ phase,prompt,schema,effort })
    now += durations[index] ?? 0
    const reply = replies[index]
    if (reply instanceof Error) throw reply
    return JSON.stringify(reply)
  }, budget, phase => trace.push(phase))
  budget.check()
  // Assertions inside a turn could be caught as a recoverable SDK failure.
  assert.ok(calls.length <= replies.length)
  const payloads = calls.map(call => JSON.parse(call.prompt.split('\n').at(-1)!))
  return { result, trace, calls, payloads }
}

const full = ['design','compose','review','repair','review']
const sequence = (phases:string[]) => phases.flatMap(phase => [phase,'call ' + phase])

test('首轮方案经批准后选型回退，修订与独立复评分别收到正确的源码、范围和问题', async () => {
  const first = await generate(agentBrief.parse({ ...request,kind:'plan' }),[
    { title:draft.title, notes:draft.notes, blueprint:draft.blueprint, shape:'platform' },
  ])
  assert.deepEqual(first.trace,sequence(['discovery']))
  assert.equal(first.payloads[0].request,request.instruction)
  assert.equal(first.calls[0]!.effort,'low')
  assert.ok(!('files' in first.result))
  assert.equal(first.result.blueprint?.goal,plan)
  const approved = agentBrief.parse({ ...build, plan:first.result.blueprint.goal })
  const { result,trace,calls,payloads } = await generate(approved,[decline,{ ...draft, changesLinkedRecords:true },assessment,patch,clear])
  assert.deepEqual(trace,sequence(full))
  assert.ok(calls.every(call => call.effort === 'medium'))
  assert.deepEqual(calls.map(call => Reflect.get(call.schema,'required')),[
    ['studio','topicsDesk'],['blueprint','title','notes','files','suggestions','scenario','changesLinkedRecords'],['issues'],['edits'],['issues'],
  ])
  const [choice,compose,before,repair,after] = payloads
  assert.deepEqual(choice,{ original:request.original,request:request.instruction,approvedPlan:plan,previous:null })
  assert.equal(compose.approvedPlan,plan)
  assert.equal(compose.previousFiles,null)
  assert.deepEqual(before.brief,approved)
  assert.deepEqual(before.candidate.files,draft.files)
  assert.equal(before.evidence.followup,undefined)
  assert.ok(!('changesLinkedRecords' in before.candidate))
  assert.ok(!('changesLinkedRecords' in result))
  assert.equal(repair.plan,plan)
  assert.deepEqual(repair.files,draft.files)
  assert.deepEqual(repair.issues,{ architecture:draft.blueprint.architecture,scenario:draft.scenario,...assessment })
  assert.deepEqual(after.brief,approved)
  assert.deepEqual(after.evidence.followup,{ before:draft.files,blockers:[blocker] })
  const files = { ...draft.files, js:draft.files.js.replace(find,replace) }
  assert.deepEqual(after.candidate.files,files)
  assert.deepEqual(before.evidence.structure,structureEvidence(draft.files, { blueprint:draft.blueprint, scenario:draft.scenario }))
  assert.notDeepEqual(after.evidence.structure,before.evidence.structure)
  assert.deepEqual(after.evidence.structure,structureEvidence(files, { blueprint:draft.blueprint, scenario:draft.scenario }))
  assert.ok('files' in result)
  assert.deepEqual(result.files,files)
  assert.equal(result.notes,draft.notes)
})

test('复评在截止前一毫秒成功才采用修订，截止时返回或抛错均保留初稿', async () => {
  for (const [end,reply] of [[deadline-1,clear],[deadline,clear],[deadline-1,new Error('fixture-error')]] as const) {
    const { result,trace } = await generate(build,[decline,draft,assessment,patch,reply],[0,0,0,0,end])
    assert.deepEqual(trace,sequence(full))
    assert.ok('files' in result)
    if (end < deadline && reply === clear) {
      assert.ok(result.files.js.includes(replace))
      assert.equal(result.notes,draft.notes)
    } else {
      assert.deepEqual(result.files,draft.files)
      assert.match(result.notes,end === deadline ? /时间不足/ : /待解决项/)
      assert.match(result.notes,/人工验收第 1 项/)
      assert.doesNotMatch(result.notes,/fixture-error|预览未区分客户|标题过长/)
    }
  }
})

test('首轮复核预算差一毫秒时只显示选型和实现，保留初稿并提示复核未完成', async () => {
  const { result,trace } = await generate(build,[decline,{ ...draft, changesLinkedRecords:true }],[0,deadline-9_999])
  assert.deepEqual(trace,sequence(['design','compose']))
  assert.ok('files' in result)
  assert.deepEqual(result.files,draft.files)
  assert.ok(!('changesLinkedRecords' in result))
  assert.match(result.notes,/时间不足.*独立复核未完成/)
})

test('修订预算差一毫秒时不通知修订阶段也不调用模型', async () => {
  const { result,trace } = await generate(build,[decline,draft,assessment],[0,0,deadline-19_999])
  assert.deepEqual(trace,sequence(full.slice(0,3)))
  assert.ok('files' in result)
  assert.deepEqual(result.files,draft.files)
  assert.match(result.notes,/时间不足/)
})

test('选型不得用旧渠道替换批准方案中的唯一渠道', async () => {
  const selection = { topicsDesk:false,studio:{
    title:'编辑室',subtitle:'手写',entity:'客户',focus:'内容管理',topics:['读者提问'],channels:['月刊'],
    formats:[{id:'article',label:'文章',hint:'正文',instruction:'写文章'},
      {id:'script',label:'脚本',hint:'镜头',instruction:'写脚本'}],
    ai:false,calendar:false,insights:false,accent:'#125548',
  } }
  const corrected = { ...selection,studio:{ ...selection.studio,channels:['周刊'] } }
  const { result,trace } = await generate(build,[selection,corrected])
  assert.deepEqual(trace,[...sequence(['design','repair']),'compose','review'])
  assert.ok('files' in result)
  assert.deepEqual(readComposition(result.files)?.studio.channels,['周刊'])
})
