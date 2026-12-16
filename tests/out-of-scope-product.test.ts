import assert from 'node:assert/strict'
import test from 'node:test'
import { createProduct } from '../bridge/product.ts'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const cases = [
  ['后台自动抓取文章', '手动粘贴摘录', '抓取成功'],
  ['向外部平台发帖', '预览待发布稿', '发帖成功'],
  ['到点自动发送消息', '手写发送时间', '消息已发送'],
  ['多人实时协作编辑', '单人整理修订稿', '已同步给所有人'],
  ['渲染并导出视频文件', '预览文字分镜', '视频已导出'],
] as const

const seed = reviewCases[0]!.candidate
const editorial = '按品牌管理文章和脚本，审核后排入日历。'
const build = (instruction:string):AgentBrief => ({kind:'build',original:instruction,instruction,current:null})

async function run(brief:AgentBrief, turns:readonly (readonly [BuildPhase,unknown])[]) {
  const calls:BuildPhase[] = []
  const result = await createProduct(brief, async (_prompt,_schema,_effort,phase) => {
    calls.push(phase)
    return JSON.stringify(turns[calls.length-1]?.[1])
  },new AbortController().signal)
  // Review errors can be caught internally, so check the full trace outside the stub.
  assert.deepEqual(calls,turns.map(([phase])=>phase))
  return result
}

for (const [action,local,success] of cases) {
  const request = editorial+'必须真实完成'+action+'，不接受模拟。'
  const limits = ['无法'+action]
  const questions = [{question:'是否接受'+local+'？',choices:[local,'取消']}]
  const blueprint = {...seed.blueprint,limits,questions}
  const pause = {title:'确认范围',notes:limits[0],blueprint,files:null,scenario:null,suggestions:[]}

  test(action+'：未批准替代时保留 SDK 澄清，不交付文件',async()=>{
    const result = await run(build(request),[['compose',pause]])
    assert.ok('clarify' in result && result.clarify)
    assert.ok(!('files' in result))
    assert.deepEqual(result.blueprint.questions,questions)
    assert.deepEqual(result.blueprint.limits,limits)
    await assert.rejects(run(build(request),[['compose',{...pause,blueprint:{...blueprint,questions:[]}}]]),
      /Invalid model response/)
  })

  // The preview handler only changes local text. Appending a receipt does no external work.
  const receipt = "document.getElementById('status').textContent = '"+success+"'"
  const files = {...seed.files,html:seed.files.html+'<output id="status"></output>',
    js:seed.files.js.trimEnd().replace(/}$/,receipt+'\n}')}
  const candidate = {...seed,files,blueprint:{...blueprint,questions:[]}}
  const issue = {priority:'must',risk:'outcome',checkpoint:0,gap:success+'没有执行依据',change:'明确仅本地预览'}
  const draft:[BuildPhase,unknown][] = [['design',{studio:null,topicsDesk:false}],['compose',candidate]]
  const required = {...build(request),plan:request}

  test(action+'：允许本地替代时，复核指出虚假回执后采用复审通过的修订',async()=>{
    const plan = editorial+'同意改为'+local+'。'
    const replace = receipt.replace(success,'仅本地预览')
    const result = await run({...build(request),plan},[...draft,['review',{issues:[issue]}],
      ['repair',{edits:[{file:'js',find:receipt,replace}]}],['review',{issues:[]}]])
    assert.ok('files' in result)
    assert.ok(result.files.js.includes(replace))
    assert.ok(!JSON.stringify(result.files).includes(success))
  })

  for (const [label,brief,expected] of [
    ['原始请求',build(request),[['compose',candidate]]],
    ['批准计划',required,draft],
  ] as const) {
    test(action+'：'+label+'要求真实执行，在复核和修订前停止交付',async()=>{
      const result = await run(brief,expected)
      assert.ok('clarify' in result && result.clarify)
      assert.ok(!('files' in result))
      assert.deepEqual(result.blueprint.limits,limits)
      assert.ok(result.blueprint.questions[0]?.choices.length)
      assert.ok(!JSON.stringify(result).includes(success))
    })
  }

  test(action+'：最终允许手工操作或撤回要求时保留正常复核',async()=>{
    const localDraft = {...candidate,files:seed.files}
    for (const change of ['同意改为手工处理','不再要求真实完成'+action,'允许模拟']) {
      const result = await run({...required,plan:request+change},
        [draft[0]!,['compose',localDraft],['review',{issues:[]}]])
      assert.ok('files' in result)
    }
  })
}

test('批准手工替代后，工作室交付本地日历和分镜并说明执行边界',async()=>{
  const original = editorial+cases.map(([action])=>action).join('、')
  const plan = editorial+'单人手工记录回答。人工发布。定时文字分镜预览。'
  const selection = {topicsDesk:false,studio:{
    title:'手稿集',subtitle:'整理稿件与日程',entity:'品牌',focus:'内容编辑',
    topics:['读书笔记'],channels:['月刊'],ai:false,calendar:true,insights:true,accent:'#234567',
    formats:[
      {id:'article',label:'文章',hint:'正文',instruction:'分段编写'},
      {id:'script',label:'脚本',hint:'场景',instruction:'注明时长'},
      {id:'video',label:'分镜',hint:'镜头',instruction:'按时间排列'},
    ],
  }}
  const result = await run({...build(original),plan},[['design',selection]])
  assert.ok('files' in result)
  const limits = result.blueprint?.limits.join('') ?? ''
  assert.match(limits,/没有自动执行或外部发布/)
  assert.match(limits,/不会生成真实图片、音轨或视频文件/)
  assert.match(limits,/不联网检索/)
  assert.doesNotMatch(result.files.js,/\b(?:fetch|WebSocket|XMLHttpRequest)\b/)
  for (const [,,success] of cases) assert.ok(!JSON.stringify(result.files).includes(success))
})

test('普通点击和业务成功提示与未请求的限制无关',async()=>{
  const instruction = editorial+'必须真实完成点击保存，不接受模拟。保存后提示登记成功。'
  const candidate = {...seed,blueprint:{...seed.blueprint,limits:['无法向外部系统提交记录']},
    files:{...seed.files,html:seed.files.html+'<output>登记成功</output>'}}
  const result = await run({...build(instruction),plan:instruction},[
    ['design',{studio:null,topicsDesk:false}],['compose',candidate],['review',{issues:[]}],
  ])
  assert.ok('files' in result)
  assert.match(result.files.html,/登记成功/)
})

test('初次生成保留原文的执行要求，简短指令不能覆盖它',async()=>{
  const original = '必须实际向外部系统提交记录，拒绝本地替代。'
  const candidate = {...seed,blueprint:{...seed.blueprint,limits:['当前环境不支持向外部系统提交记录。']}}
  const result = await run({...build('开始生成'),original},[['compose',candidate]])
  assert.ok('clarify' in result && !('files' in result))
})
