import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBuild, type AgentBrief } from '../shared/contracts.ts'
import { featureCoverage } from '../bridge/feature-coverage.ts'
import { productDepth } from '../bridge/product-depth.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

const candidate = agentBuild.parse({
  title:'操作记录', notes:'样例', files:{html:'<main></main>',css:'',js:''},
  blueprint:{goal:'操作日志',steps:['保留最近 30 天操作日志'],storage:'保存日志',checks:['日志可见'],limits:[],questions:[]},
})
const approved=(plan:string):AgentBrief=>({
  kind:'build',original:'会员、充值',instruction:'原先提出供应商和报价',plan,current:null,
  previousBlueprint:{...candidate.blueprint!,goal:'旧版配送'},
})
const base='库存、订单、退款联动工作台。\n请优先采纳我的反馈：'
const evidence=(brief:AgentBrief)=>JSON.parse(JSON.stringify(reviewEvidence(brief,candidate))).coverage

test('保留期限只限制数据，独立复核仍能看见已有业务，缺少的词仅供核对',()=>{
  for (const note of ['仅保留30天','只保留三十天操作日志','只保留最近 30 天的操作日志，其余模块和验收项不变。']) {
    const brief=approved(base+note)
    const before=structuredClone(brief)
    const result=evidence(brief)
    assert.equal(productDepth(brief),'platform',note)
    for (const term of ['库存','订单','退款']) assert.ok(result.reviewTerms.includes(term),note)
    assert.equal(result.source,'plan')
    assert.match(result.guidance,/不得据此强制补项/)
    assert.deepEqual(brief,before)
  }
})

test('改成限时工具和明确缩减确实替换整个方案，不复活原项目、旧蓝图和前一次反馈',()=>{
  for (const note of ['改成30天健身计划','只做30天健身工具','缩减为健身工具','仅保留30天操作日志。\n请优先采纳我的反馈：改为健身工具']) {
    const brief=approved(base+note)
    assert.equal(productDepth(brief),'focused',note)
    const {reviewTerms}=evidence(brief)
    assert.ok(reviewTerms.includes('健身'),note)
    assert.doesNotMatch(reviewTerms.join(' '),/库存|退款|订单|会员|充值|供应商|报价|配送|日志/)
  }
})

test('局部答复不替代其他模块，排除未答问题、被拒选项及方案中的说明字段',()=>{
  const plan=['库存、订单。需要自动订购吗？','使用者 · 模拟店员','数据 · 供货','失败处理 · 理赔',
    '发送字段 · 收件人','返回内容 · 赠券','范围 · 不涉及退款','仍待确认，尚未选择 · 要不要配送？',
    '视频还是分镜？ ：只保留分镜'].join('\n')
  assert.deepEqual(evidence(approved(plan)).reviewTerms,['库存','订单','分镜'])
})

test('撤回部分模块后保留的事项仍在，取消引发的状态改变不算撤回功能',()=>{
  for (const action of ['删除','去掉']) {
    const brief=approved('会员、库存、订单。\n请优先采纳我的反馈：'+action+'库存和订单保留会员。')
    assert.deepEqual(evidence(brief).reviewTerms,['会员'])
  }
  const brief=approved('仅以以下范围为准，未保留的要求已取消，改写项替代原要求。\n1. 正选、候补\n验收 · 取消正选后候补转正')
  assert.deepEqual(evidence(brief).reviewTerms,['正选','候补','转正'])
})

test('无批准正文的追改只比较本次指令，新增线索仍受原有上限约束',()=>{
  const instruction='更新重量，'+Array.from({length:40},(_,i)=>'item'+i).join(',')
  const input={...approved('库存、订单'),plan:undefined,instruction,current:candidate.files}
  const result=evidence(input)
  assert.equal(result.source,'instruction')
  assert.equal(result.reviewTerms.length,24)
  assert.equal(result.truncated,true)
  assert.ok(result.reviewTerms.includes('重量'))
  assert.doesNotMatch(result.reviewTerms.join(' '),/会员|配送|库存|订单/)
  assert.deepEqual(result,featureCoverage(input,candidate.blueprint!))
})
