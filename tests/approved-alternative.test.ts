import assert from 'node:assert/strict'
import test from 'node:test'
import { executionPause } from '../bridge/execution-limits.ts'
import { planText } from '../shared/intent.ts'

function check(goal:string,step:string,limit='无法发布',answer='') {
  const original='必须真实发布，不接受模拟。'
  const blueprint={goal,steps:[step],storage:'保存草稿',checks:['查看草稿'],limits:[limit],questions:[]}
  const plan=planText(blueprint)+(answer?'\n是否调整范围？：'+answer:'')
  return executionPause({kind:'build',original,instruction:original,current:null,plan},
    {...blueprint,limits:[]})
}

test('重拟方案中的手工选择和仅准备记录可替代原执行要求',()=>{
  for (const step of ['同意人工发布','只准备发布记录','仅整理发布记录']) {
    assert.equal(check('必须真实发布，不接受模拟。',step),undefined,step)
  }
  assert.equal(check('必须真实生成文本','整理草稿','无法生成文本','同意改为手写文本'),undefined)
  assert.equal(check('Must actually publish.','I agree to publish manually.','Cannot publish.'),undefined)
})

test('真实生成文本的要求不扩展到人工操作和记录',()=>{
  for (const goal of ['必须真实生成 AI 文本并由我手动发布','必须真实生成 AI 文本并只准备发布记录']) {
    assert.equal(check(goal,'查看文本'),undefined,goal)
  }
})

test('无关许可、拒绝替代和重新要求执行均保留批准方案的限制',()=>{
  for (const step of ['允许本地保存','同意手写文本','不同意人工发布','同意人工发布，但仍必须真实发布','同意手写文本但必须真实发布']) {
    assert.equal(check('必须真实发布',step)?.clarify,true,step)
  }
  assert.equal(check('必须真实发布','I agree to publish manually.','Cannot publish.','Must actually publish.')?.clarify,true)
  assert.equal(check('Must actually publish.','Save drafts locally.','Cannot publish.')?.clarify,true)
  assert.equal(check('必须真实发布','同意人工发布','无法生成文本','必须真实生成文本')?.clarify,true)
})
