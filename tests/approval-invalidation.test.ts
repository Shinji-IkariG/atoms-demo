import assert from 'node:assert/strict'
import test from 'node:test'
import { promptFor } from '../bridge/prompt.ts'

function build(instruction: string) {
  return promptFor({ original: instruction, instruction, kind: 'build', current: null })
}

for (const [workflow, simple] of [
  ['染坊管理系统，关联订单和配方，审核配方后才能投染', '单页染料用量换算器'],
  ['展馆管理系统，关联预约和展位，审批布展图后才能进场', '静态展馆介绍页'],
  ['苗圃管理系统，关联库存和配送，审核批次后才能出圃', '单个浇水计时器'],
] as const) {
  test(`linked build gets approval rules while simple tool stays lean: ${workflow}`, () => {
    const prompt = build(workflow)
    assert.match(prompt, /If approval is required, bind it to ID and reviewed revision/)
    assert.match(prompt, /Require valid approval in both saved and staged states for gated actions/)
    assert.match(prompt, /Core field or link edits invalidate approval until separate reapproval\. Unrelated notes do not/)
    assert.match(prompt, /Keep prior revisions and decisions viewable/)
    assert.doesNotMatch(build(simple), /reviewed revision|separate reapproval/)
  })
}
