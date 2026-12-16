import assert from 'node:assert/strict'
import test from 'node:test'
import { executionPause } from '../bridge/execution-limits.ts'
import { planText } from '../shared/intent.ts'

const mail = {
  limit:'无法发送邮件', demand:'必须真实发送邮件。', local:'只做本地模拟发送邮件。',
  omissions:['接受省略发送邮件。','改为省略发送邮件。'], reject:'不接受省略发送邮件。',
}
const upload = {
  limit:'Cannot upload files', demand:'Must actually upload files.', local:'Simulate upload files.',
  omissions:['I agree to omit upload files.'], reject:'I do not agree to omit upload files.',
}

function check(goal:string,answer:string,limits:string[],approved:boolean) {
  const blueprint={goal,steps:['查看草稿'],checks:['核对内容'],storage:'本地',limits,questions:[]}
  const original=goal+' '+answer
  if (!approved) return executionPause({kind:'plan',original,instruction:original,current:null},blueprint)
  const plan=planText(blueprint)+'\n是否调整范围？：'+answer
  return executionPause({kind:'build',original:goal,instruction:goal,current:null,plan},{...blueprint,limits:[]})
}

for (const approved of [false,true]) {
  for (const [a,b] of [[mail,upload],[upload,mail]] as const) {
    const goal=a.demand+' '+b.demand
    const run=(answer:string)=>check(goal,answer,[a.limit,b.limit],approved)
    test(`${approved?'批准':'规划'}时仅解除指定限制 ${a.limit}`,()=>{
      for (const change of [a.local,...a.omissions]) {
        assert.ok(run(change)?.notes.startsWith(b.limit),change)
        assert.equal(run(change+' '+b.local),undefined)
        assert.ok(run(change+' '+a.demand)?.notes.startsWith(a.limit))
      }
      assert.ok(run(a.reject)?.notes.startsWith(a.limit))
    })
    test(`${approved?'批准':'规划'}时范围选项与拒绝移除的边界 ${a.limit}`,()=>{
      const choices=run('查看草稿')!.blueprint!.questions[0]!.choices
      assert.equal(choices.length,2)
      for (const choice of choices) assert.equal(run(choice),undefined)
      assert.ok(run('不同意移除无法执行的操作')?.clarify)
    })
  }
}
