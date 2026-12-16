import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedCriteria, requestFix } from '../web/src/approved-criteria.ts'
import { needsCodeEdit } from '../bridge/studio/coverage.ts'
import type { AgentBrief } from '../shared/contracts.ts'

test('manual trace reads the submitted criteria only and never takes criteria from later free text',()=>{
  const plan='首版目标\r\n1. 保存\r\n验收 · 改数量后总计重算\r\n验收 · 原文保留\n验收 · 原文保留\n范围 · 手工审核\n请优先采纳我的反馈：删除导出\n验收 · 引用旧版要求'
  assert.deepEqual(approvedCriteria(plan),['改数量后总计重算','原文保留'])
  for(const other of [undefined,null,'只写文案','在标题显示验收 · 旧版','验收 ·   '])assert.deepEqual(approvedCriteria(other),[])
})
test('a reported behavior issue starts a code edit for a generated workbench',()=>{
  const fix=requestFix(1,['两次归还后核对数量'])
  const brief:AgentBrief={kind:'build',instruction:'保留原有设置\n\n'+fix,original:'借还',current:{html:'',css:'',js:''}}
  assert.ok(needsCodeEdit(brief))
  assert.match(fix,/保留现有数据/)
  assert.equal(needsCodeEdit({...brief,instruction:'把主色换成蓝色'}),false)
  assert.equal(needsCodeEdit({...brief,plan:'仅更换主色'}),false)
})
