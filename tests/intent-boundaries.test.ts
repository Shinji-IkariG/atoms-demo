import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentBrief, BuildPhase } from '../shared/contracts.ts'
import { createProduct } from '../bridge/product.ts'
import { productDepth, needsProductReview } from '../bridge/product-depth.ts'
import { compileStudio } from '../bridge/studio/compile.ts'
import { coverageGaps } from '../bridge/studio/coverage.ts'
import { chooseStudio, couldCompose, type Selection } from '../bridge/studio/selection.ts'
import { reviewCases } from './fixtures/product-reviews.ts'

const initial = (plan:string):AgentBrief => ({kind:'build',original:plan,instruction:plan,plan,current:null})
const studio:Selection = {topicsDesk:false,studio:{
  title:'港湾编辑室',subtitle:'按品牌创作',entity:'品牌',focus:'推广内容',
  topics:['常见问题'],channels:['月刊'],ai:false,calendar:true,insights:true,accent:'#123456',
  formats:[{id:'article',label:'文章',hint:'正文',instruction:'分段写'},
    {id:'script',label:'脚本',hint:'场景',instruction:'注明时长'}],
}}
const current=compileStudio(studio.studio,false)
const change=(instruction:string):AgentBrief=>({kind:'build',current,original:studio.studio.focus,instruction})
const feedback='\n请优先采纳我的反馈：'
const editor='按品牌编辑文章和脚本，审稿后安排日历。'
const rental='器材租赁工作台，库存、订单、退款联动。按门店汇总逾期归还情况。\n模块分工 · 订单\n模块分工 · 库存\n模块分工 · 结算\n验收 · 退货回补库存\n验收 · 统计逾期'
const design={goal:rental,architecture:{modules:['订单','库存','结算'],audience:'店员',flow:'租出后归还',ai:null,recovery:'重试'},
  steps:['登记','出库','归还'],checks:['回补库存','核对逾期'],storage:'本地',limits:[],questions:[]}

test('局部数据保留、统计口径和明确保留其他模块不降低复杂应用的实现与复核深度',()=>{
  for (const text of ['只保留最近 30 天的操作日志，其余模块和验收项不变。',
    '只保留近三个月的日志', '改为按自然月汇总退款，其余不变。','改为按门店统计收入',
    '改成每个工作日登记，其他模块照旧。']) {
    const request=rental+feedback+text
    assert.equal(productDepth(initial(request)), 'platform',text)
    assert.equal(productDepth({...initial(request),kind:'plan',plan:undefined}), 'platform',text)
    assert.equal(needsProductReview(initial(request),design),true,text)
  }
  for (const text of ['只保留订单列表，其他不保留','仅做按月统计退款的小工具','改为按门店统计退款，其他不变。仅保留日历',
    '只保留近三个月的日志'+feedback+'最终只做登记表']) {
    assert.equal(productDepth(initial(rental+feedback+text)), 'focused',text)
  }
})

test('局部调整提及率周期不重置早先批准的体裁、日历和观察能力',()=>{
  const brief=initial(editor+feedback+'改为按自然周对比本周和上周提及率，其余模块不变。')
  assert.ok(couldCompose(brief))
  const reduced={...studio,studio:{...studio.studio,calendar:false,insights:false,formats:studio.studio.formats.slice(0,1)}}
  assert.deepEqual(coverageGaps(brief,reduced).sort(),['missing:calendar','missing:insights','missing:script'])
})

test('支持本周日历、观察日期区间和本周对上周，行业主题不会被当成交易功能',async()=>{
  for (const task of ['一键查看本周日历，提及观察可自选起止日期筛选，按自然周对比提及率。',
    '手工记录回答，按来源检索，比较上周和本周提及率。','按品牌统计提及率，切换品牌隔离记录。',
    '给门店写订单退款和销售提成政策的科普文章和视频脚本，内容库按格式和状态筛选。',
    '为财务培训课撰写介绍如何计算佣金的文章和课前脚本。',
    '创作新能源车型对比文章和视频脚本。',
    '不需要按渠道对比提及率。只用本地编辑。']) {
    const brief=initial(editor+task)
    assert.ok(couldCompose(brief),task)
    if (!task.startsWith('不需要')) assert.deepEqual(await chooseStudio(brief,async()=>JSON.stringify(studio)),studio)
  }
})

test('编辑与交易联动走通用实现及独立复核，跳过不适用的配置选择',async()=>{
  const brief=initial('为多家门店做推广工作台。'+editor+'登记每条推广带来的订单金额和退款，按净收入结算提成。\n验收 · 100 元订单退款 20 元，按 10% 计算得到 8 元。')
  const phases:BuildPhase[]=[]
  await createProduct(brief,async(_prompt,_schema,_effort,phase)=>{
    phases.push(phase)
    return JSON.stringify(phase==='compose'?reviewCases[3]!.candidate:{issues:[]})
  },new AbortController().signal)
  assert.deepEqual(phases,['compose','review'])
})

test('同一短需求超出配置能力时，绕过选型但保留独立复核',async()=>{
  const brief=initial('编辑文章和脚本，登记订单金额和退款，按净收入结算提成。')
  assert.equal(couldCompose(brief),false)
  const phases:BuildPhase[]=[]
  await createProduct(brief,async(_prompt,_schema,_effort,phase)=>{
    phases.push(phase)
    return JSON.stringify(phase==='compose'?reviewCases[3]!.candidate:{issues:[]})
  },new AbortController().signal)
  assert.deepEqual(phases,['compose','review'])
})

test('超出当前组件的数据操作从首次批准及追改均直达代码实现，不多花一次选型',async()=>{
  for (const task of ['在内容库为已保存稿件增加按更新时间范围筛选的控件，并显示过滤前后的条数。',
    '内容库按作者筛选。','内容库按评分筛选。','按渠道汇总提及率。','对比文章和脚本的字数。','提及观察按渠道对比本周和上周提及率。','自选两周对比提及率。',
    '比较本月与上月提及率。','按自然周比较各门店订单转化率。',
    '比较各平台本周与上周的提及率。','按自然周对比过去四周的提及率。',
    '按日期筛选日历排期。','登记订单金额和退款，计算佣金。','开单扣库存，退货回补库存。']) {
    assert.equal(couldCompose(initial(editor+'手工记录回答。'+task)),false,task)
    assert.equal(await chooseStudio(change(task),async()=>assert.fail(task),studio),null)
  }
})

test('新增操作不能由副标题替代，明确改副标题仍可快速组装',async()=>{
  const copy={...studio,studio:{...studio.studio,subtitle:'快捷创作'}}
  let calls=0
  const select=async()=>{calls++;return JSON.stringify(copy)}
  assert.equal(await chooseStudio(change('新增快捷键打开创作中心'),select,studio),null)
  assert.equal(calls,1)
  const instruction=change('把副标题改成快捷创作')
  assert.deepEqual(await chooseStudio(instruction,select,studio),copy)
  const wrongTitle={...studio,studio:{...studio.studio,title:'快捷创作'}}
  assert.equal(await chooseStudio(instruction,async()=>JSON.stringify(wrongTitle),studio),null)
})
