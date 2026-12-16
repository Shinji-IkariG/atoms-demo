import assert from 'node:assert/strict'
import test from 'node:test'
import { executionPause } from '../bridge/execution-limits.ts'

function pause(instruction:string,...limits:string[]) {
  return executionPause({kind:'plan',original:instruction,instruction,current:null},
    {goal:instruction,steps:['打开页面'],checks:['查看结果'],storage:'本地',limits,questions:[]})
}

test('英文短句、执行限定和拒绝模拟触发确认',()=>{
  for (const request of ['Must actually charge cards.', 'Charge cards for real.',
    'The app must charge cards directly after review.', 'Charge cards, no simulation.']) {
    assert.ok(pause(request,'Cannot charge cards.')?.clarify,request)
  }
})

test('明确撤回或改由手动处理后无需确认',()=>{
  for (const change of ['Never charge cards.', 'I will charge cards manually.', 'Simulate charge cards.']) {
    assert.equal(pause('Must actually charge cards. '+change,'Cannot charge cards'),undefined,change)
  }
  assert.equal(pause('必须真实发送邮件。发送邮件改为手动。','无法发送邮件'),undefined)
})

test('其他操作的本地替代不解除邮件限制',()=>{
  for (const change of ['可以手动录入地点和日期','改为模拟上传附件','允许本地上传附件模拟','只做手动录入']) {
    assert.ok(pause('必须真实发送邮件。'+change,'无法发送邮件')?.clarify,change)
  }
})

test('多项限制逐一确认',()=>{
  const limits=['无法上传附件','无法发送邮件']
  const goal='必须真实上传附件，必须真实发送邮件。'
  assert.match(pause(goal+'同意手动上传附件。',...limits)!.notes,/发送邮件/)
  assert.ok(pause(goal+'允许模拟。',...limits)?.clarify)
  assert.equal(pause(goal+'同意手动上传附件。允许模拟发送邮件。',...limits),undefined)
})

test('限定只影响对应动作',()=>{
  assert.ok(pause('必须真实发送邮件。允许手动录入标题并发送邮件。','无法发送邮件')?.clarify)
  assert.match(pause('上传附件。发送邮件，不接受模拟。','无法上传附件','无法发送邮件')!.notes,/发送邮件/)
})
