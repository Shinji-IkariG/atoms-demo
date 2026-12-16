import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { criticPrompt } from '../bridge/product-critic.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

function review(instruction: string, js: string) {
  const brief = agentBrief.parse({ kind: 'build', original: instruction, instruction, current: null })
  const candidate = agentBuild.parse({
    title: '示例', notes: '示例', files: { html: '<main></main>', css: '', js },
  })
  const prompt = criticPrompt(brief, candidate, reviewEvidence(brief, candidate))
  const payload = JSON.parse(prompt.split('\n').at(-1)!)
  assert.equal(payload.brief.instruction, instruction)
  assert.equal(payload.candidate.files.js, js)
  assert.match(payload.evidence.scope, /仅静态线索/)
  return payload.evidence.review.join('\n') as string
}

for (const instruction of [
  '场馆预订获批后，仅授权人员能更正时长，新版本获批后才能排期，汇总在途时长。',
  '采购申请获批后，仅授权人员能更正数量，新版本获批后才能下单，汇总在途数量。',
]) {
  test(instruction, () => {
    // 同一更正动作，对照按名称沿用批准与按记录版本校验的两种候选源码。
    const edit = 'function edit(row, amount) { if (canEdit(row)) { row.amount = amount; row.rev++ } }'
    const stale = review(instruction, `${edit}
      const approved = row => approvals.some(a => a.name === row.name)
      const canEdit = row => approved(row)
      const total = () => rows.reduce((n, row) => n + row.amount, 0)`)
    const revised = review(instruction, `${edit}
      const approved = row => approvals.some(a => a.id === row.id && a.rev === row.rev)
      const canEdit = row => editableIds.has(row.id)
      const total = () => rows.filter(row => row.active && approved(row)).reduce((n, row) => n + row.amount, 0)`)
    assert.equal(stale, revised)
    assert.match(revised, /记录 ID 与修订版本.*同名另一条记录.*关键字段更正前后的下游操作/)
    assert.match(revised, /原批准不授予编辑权.*编辑权也不代表新版本获批/)
    assert.match(revised, /最新有效记录重算.*旧贡献被替换.*其他记录不受影响.*在途量排除.*终态/)
  })
}

test('即时换算不要求审批或汇总，历史累计不套用在途口径', () => {
  const guidance = review('将米换算为厘米', 'const convert = m => m * 100')
  assert.match(guidance, /仅当需求涉及业务审批时.*勿自行增设流程/)
  assert.match(guidance, /仅当需求涉及派生总量时.*勿套用于历史累计/)
})
