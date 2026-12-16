import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrief, agentBuild } from '../shared/contracts.ts'
import { promptFor } from '../bridge/prompt.ts'
import { criticPrompt } from '../bridge/product-critic.ts'
import { reviewEvidence } from '../bridge/quality-review.ts'

function prompts(instruction: string) {
  const brief = agentBrief.parse({ kind: 'build', original: instruction, instruction, current: null })
  const candidate = agentBuild.parse({
    title: '工具', notes: '示例', files: { html: '<main></main>', css: '', js: '' },
  })
  const evidence = reviewEvidence(brief, candidate)
  const payload = JSON.parse(criticPrompt(brief, candidate, evidence).split('\n').at(-1)!)
  return { build: promptFor(brief), review: payload.evidence.review.join('\n') }
}

for (const request of [
  '退换管理平台，订单、退货、库存和报表联动，保存后可从订单详情更正退货数量',
  '预约管理平台，会员、预约、候补和日历联动，保存后可从日历更正预约日期',
]) {
  test(request, () => {
    const { build, review } = prompts(request)
    assert.match(build, /appStore\.get.*corrections by ID.*full copy.*appStore\.set\(key, next\)/)
    assert.match(review, /首次确认.*同一 ID.*跨视图.*appStore\.set.*完整快照.*最新读取.*保留其他记录/)
    assert.match(review, /同键重开.*新值未回滚.*统计与详情同源.*未重复计入/)
  })
}

test('即时换算无需新增保存或更正流程', () => {
  const { build, review } = prompts('即时长度换算，不保存数据')
  assert.doesNotMatch(build, /corrections by ID/)
  assert.match(review, /仅当需求允许更正已保存的数据时.*无需存储时跳过/)
})
