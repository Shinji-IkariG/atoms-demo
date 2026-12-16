import type { AgentResult } from '../shared/contracts.ts'
import { noticeFirst } from '../shared/review-notice.ts'
import type { parseCritique } from './product-critic.ts'

type Built = Extract<AgentResult, { files: unknown }>
type Issue = ReturnType<typeof parseCritique>['issues'][number]

// Only public acceptance criteria and fixed, user-actionable tests leave the bridge.
// Never include a reviewer's free text, source fragments or private diagnostics.
const tryThis:Record<Issue['risk'], string> = {
  persistence:'保存后刷新，核对改动是否保留。',
  isolation:'准备两条相似记录，只改一条，确认另一条不变。',
  handoff:'完成上一步，再到下一环节核对同一条记录和可用操作。',
  calculation:'换一组数字，核对操作前后的明细和合计。',
  recovery:'用无效输入试一次，再纠正并重试，核对原有记录。',
  generation:'取消一次生成，确认输入和已保存的结果都还在。',
  outcome:'换一组输入，核对结果是否随之变化。',
}

export function flagReview(candidate: Built, status: string, findings: Issue[] = []): Built {
  const issue = findings.find(item => item.priority === 'must')
  const index = issue?.checkpoint ?? 0
  const check = candidate.blueprint?.checks[index-1]
  const action = issue ? tryThis[issue.risk] : '请在预览中按人工验收清单完成一次主要操作，核对结果。'
  const location = check ? '请核对人工验收第 ' + index + ' 项。' : ''
  const label = status + location + action
  const detail = check ? '对照「' + check + '」' : ''
  // Do not truncate a condition (especially a negative) in a numbered check.
  const context = detail && (label + detail).length < 180 ? detail : ''
  return { ...candidate, notes:noticeFirst(label + context,candidate.notes) }
}
