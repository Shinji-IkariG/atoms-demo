import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentBrief, agentPlan, buildResponse, startJob } from '../shared/contracts.ts'
import { blueprint, isProposal, planText } from '../shared/intent.ts'

const base = { title:'测试', notes:'第一版' }
const brief = {
  goal:'解决时间冲突', steps:['填写时间', '查看占用'], storage:'单机保存',
  limits:['暂不通知他人'], checks:['时间相同会提示冲突'], questions:[],
}
const choice = { question:'谁来使用？', choices:['个人', '组织者'] }
const decision = { ...brief, questions:[choice] }
const ask = { ...base, clarify:true, blueprint:decision }
const build = { ...base, files:{html:'内容',css:'',js:''}, blueprint:brief }

test('a consequential question pauses a build, without granting a code version', () => {
  assert.deepEqual(buildResponse.parse(ask), ask)
  assert.equal(isProposal({ kind:'build',status:'complete', blueprint:decision }), true)
  for (const bad of [{...ask, blueprint:brief}, {...ask,files:build.files}, {...ask,clarify:false},
    {...build, blueprint:decision}, {...ask, blueprint:null}, {...base, files:null}]) {
    assert.equal(buildResponse.safeParse(bad).success, false)
  }
  assert.equal(isProposal({ kind:'build',status:'failed',blueprint:decision }), false)
  assert.equal(isProposal({ kind:'edit',status:'complete',blueprint:decision }), false)
})

test('a completed plan remains editable and bounded without any questions', () => {
  assert.equal(isProposal({kind:'plan',status:'complete'}), true)
  assert.deepEqual(agentPlan.parse(base), base)
  assert.deepEqual(agentPlan.parse({...base,blueprint:brief}).blueprint, brief)
  assert.ok(planText(brief).includes(brief.checks[0]!))
  assert.ok(planText(brief).includes(brief.limits[0]!))
  assert.ok(!planText(decision).includes(choice.question))
  assert.equal(isProposal({kind:'build',status:'complete',blueprint:brief}), false)
  assert.deepEqual(buildResponse.parse(build), build)
  for (const bad of [{goal:' '}, {storage:'\u0000'}, {limits:['\ud800']}, {steps:[]}, {checks:[]},
    {questions:[choice,choice]}, {questions:[{ ...choice,choices:['a','a ']}]},
    {questions:[{ ...choice,choices:['a']}]}, {extra:true}]) {
    assert.equal(blueprint.safeParse({...brief,...bad}).success,false)
  }
})

test('new jobs cannot submit model metadata or previous application data', () => {
  const input={kind:'plan',original:'目标',instruction:'细化',current:null,previousBlueprint:brief}
  assert.deepEqual(agentBrief.parse(input),input)
  assert.equal(agentBrief.safeParse({...input,values:{x:1}}).success, false)
  assert.equal(startJob.safeParse({kind:'plan',id:crypto.randomUUID(),baseId:null,
    instruction:'细化',blueprint:brief}).success,false)
})

test('a malformed decision cannot masquerade as an old plan or authorize a build', () => {
  const invalid = { ...decision, questions:[{question:'选哪种？',choices:['A',' A']}] }
  assert.equal(agentPlan.safeParse({...base,blueprint:invalid}).success,false)
  assert.equal(buildResponse.safeParse({...build,blueprint:invalid}).success,false)
  assert.equal(buildResponse.safeParse({...build,blueprint:null}).success,true)
  assert.equal(agentPlan.safeParse({...base,blueprint:null}).success,true)
})
