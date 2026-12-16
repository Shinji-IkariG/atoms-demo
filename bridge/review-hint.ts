import type { AgentResult } from '../shared/contracts.ts'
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

const riskLabel: Record<Issue['risk'], string> = {
  persistence:'保存与重开', isolation:'记录隔离', handoff:'跨步骤衔接',
  calculation:'数值计算', recovery:'纠错重试', generation:'取消生成', outcome:'输出结果',
}

export function flagReview(candidate: Built, status: string, findings: Issue[] = []): Built {
  const [issue,...others] = findings.filter(item => item.priority === 'must')
  const checks = candidate.blueprint?.checks
  const index = issue?.checkpoint ?? 0
  const check = checks?.[index-1]
  const action = issue ? tryThis[issue.risk] : '请在预览中按人工验收清单完成一次主要操作，核对结果。'
  const location = check ? '请核对人工验收第 ' + index + ' 项。' : ''
  // A proposed scenario is not evidence of execution. Free-form notes may claim success.
  const reuse = '沿用上版操作，本次改动请手动核对。'
  const warning = candidate.notes.startsWith(reuse) ? reuse : ''
  const extra = others.map(({checkpoint,risk}) =>
    (checks?.[checkpoint-1] ? '第' + checkpoint + '项' : '') + riskLabel[risk])
  const pending = extra.length ? '另需核实：' + extra.join('、') + '。' : ''
  const label = status + '生成时尚未自动验证操作流程。' + warning + location + action
  // Do not truncate a condition (especially a negative) in a numbered check.
  const detail = check ? '对照「' + check + '」。' : ''
  const context = (label + detail + pending).length <= 180 ? detail : ''
  return { ...candidate, notes:label + context + pending }
}
