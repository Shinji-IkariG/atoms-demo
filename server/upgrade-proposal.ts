import { agentClarification, type AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { explicitlyDisablesAI } from './approved-mode.ts'
import { ApiError } from './problem.ts'

export function upgradeProposal(brief: AgentBrief, blueprint: Blueprint) {
  if (explicitlyDisablesAI(brief.instruction)) {
    throw new ApiError(422, 'INVALID_CODE', '你已要求关闭应用内 AI，但生成结果仍使用了它。已保留上版，请重新生成。')
  }
  // A build with a final plan cannot reopen clarification on the same job.
  if (brief.plan) {
    throw new ApiError(422, 'INVALID_CODE', '新增应用内 AI 需要明确确认。已保留上版，请重新拟定并确认包含此能力的方案。')
  }
  return agentClarification.parse({
    title: '确认是否新增应用内 AI',
    notes: '上版仍可使用。请确认是否新增应用内 AI，勾选“只用本地逻辑，不启用应用内 AI”可在本轮关闭此能力，保留手工操作。启用后，每次发送内容仍需单独确认。',
    clarify: true,
    blueprint: {
      ...blueprint,
      questions: [{
        question: '启用后，你希望如何人工核对结果？',
        choices: ['对照原文逐项核对后采用', '先编辑草稿，再确认采用'],
      }],
    },
  })
}
