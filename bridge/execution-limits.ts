import { agentClarification, type AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { approvedWork } from './studio/coverage.ts'
import { scopeClauses } from './resolved-scope.ts'

const insist = /(?:必须|务必|一定要|要求|需要)(?:由系统)?(?:真实|实际|真正)/
const decline = /(?:不接受|拒绝|不允许|不能只|不要只)(?:用|做|提供)?(?:模拟|本地|手动|人工|预览|演示)/
const alternative = /^(?:已选·)?(?:我|现在|最终|请)*(?:接受|允许|同意|可以|改为|改成|只需|只做)(?:改为|使用|用|做)?(?:模拟|本地|手动|手工|人工|预览|演示)/
const withdrawn = /无需|不用|不必|不要|不再|不需要|取消|撤回|不要求|并非|不是/

// Match the unavailable operation itself, never a success label in generated code.
function required(source:string, operation:string) {
  let demanded = false
  let mentioned = false
  let refused = false
  for (const {clause,resets} of scopeClauses(source)) {
    const accepted = alternative.test(clause)
    if (resets || accepted || clause.endsWith('移除无法执行的操作') || /(?:取消|撤回|不再要求)(?:原|上述|之前的)?(?:限定|要求|真实执行)/.test(clause)) {
      demanded = mentioned = refused = false
    }
    if (accepted) continue
    if (clause.includes(operation)) {
      const prefix = clause.slice(0,clause.indexOf(operation))
      mentioned = !withdrawn.test(prefix) && !/无法|不能|不支持/.test(prefix)
      demanded = mentioned && (demanded || insist.test(prefix))
    }
    if (decline.test(clause) && !/不再|撤回|取消/.test(clause)) refused = true
  }
  return demanded || (mentioned && refused)
}

export function executionPause(brief:AgentBrief, blueprint?:Blueprint|null) {
  if (!blueprint) return
  // A candidate cannot erase a known constraint by omitting its limits.
  const approvedLimits = brief.plan?.split('\n').flatMap(line => {
    const match = /^\s*范围\s*·\s*(.+)$/.exec(line)
    return match ? [match[1]!.trim()] : []
  }) ?? []
  const limits = [...blueprint.limits,...approvedLimits.filter(line=>line.length<=150)]
  if (!limits.length) return
  // A new approved scope replaces the original. Edits refer to the current version.
  const instruction = brief.current || brief.plan || brief.original === brief.instruction
    ? brief.instruction : brief.original + '\n' + brief.instruction
  const source = approvedWork({...brief,instruction}).replace(/[ \t]/g,'')
  for (const limit of limits) {
    for (const part of limit.normalize('NFKC').toLowerCase().replace(/\s/g,'').split(/[,。;!]/)) {
      const operation = /^(?:当前|应用|环境|预览|本应用|本工具|本地|暂)*(?:无法|不能|不支持|不会|没有权限)(?:真实|实际)?(?:执行|完成)?(.{2,})$/.exec(part)?.[1]
      if (!operation || !required(source,operation)) continue
      return agentClarification.parse({
        title:'请重新确认执行范围', clarify:true,
        notes:limit.replace(/[。.!！]$/, '')+'。请调整范围后再生成。',
        blueprint:{...blueprint,limits:blueprint.limits.includes(limit) ? blueprint.limits : [limit,...blueprint.limits.slice(0,3)],questions:[{
          question:'当前应用无法完成所要求的操作，是否调整范围？',
          choices:['改为本地准备和手工执行','移除无法执行的操作，重新拟定范围'],
        }]},
      })
    }
  }
}
