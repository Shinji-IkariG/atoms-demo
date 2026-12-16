import { agentClarification, type AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { approvedWork } from './studio/coverage.ts'
import { scopeClauses } from './resolved-scope.ts'

const insist = /(?:必须|务必|一定要|要求|需要)(?:由系统)?(?:真实|实际|真正)|\bmust (?:(?:actually|really) |$)/
const decline = /(?:不接受|拒绝|不允许|不能只|不要只)(?:用|做|提供)?(?:模拟|本地|手动|人工|预览|演示)|\b(?:no|without|do not accept) (?:a )?(?:simulation|mock|demo)\b/
const consent = /^(?:已选·)?(?:我|现在|最终|请)*(?:接受|允许|同意|可以|改为|改成|只需|只做)(?:改为|使用|用|做)?/
const alternative = /^(?:模拟|本地|手动|手工|人工|预览|演示|手写)/
const withdrawn = /无需|不用|不必|不要|不再|不需要|取消|撤回|不要求|并非|不是|\b(?:never|do not|don't|must not|cannot|no need to) /

function normalizeSpacing(text:string) {
  return text.replace(/[ \t]+/g,' ').replace(/(?<![a-z]) | (?![a-z])/g,'')
}

// Match the unavailable operation itself, never a success label in generated code.
function required(source:string, operation:string, operations:ReadonlyMap<string,string>) {
  let demanded = false
  let mentioned = false
  let refused = false
  let related = operations.size === 1
  for (const {clause:raw,resets} of scopeClauses(source)) {
    const clause = raw.replace(/^(?:\d+\.|验收·)/, '')
    const index = clause.indexOf(operation)
    if (index >= 0 || [...operations.keys()].some(action=>clause.includes(action))) related = index >= 0
    const prefix = clause.slice(0,index)
    const suffix = clause.slice(index + operation.length)
    // A named concession applies only to that operation. The generic choices
    // offered by executionPause still withdraw the entire execution demand.
    const choice = consent.exec(clause)?.[0]
    const target = choice ? clause.slice(choice.length) : ''
    const generic = target === '本地准备和手工执行' ||
      (operations.size === 1 && /^(?:模拟|手工处理)$/.test(target))
    const handwritten = /^手写(.+)$/.exec(target)?.[1]
    const omitted = suffix === '' && index >= 0 && (
      (choice && target === '省略'+operation) ||
      /^(?:已选·)?(?:i |we )?agree to omit $/.test(prefix)
    )
    const accepted = generic || omitted || (handwritten && operation.endsWith(handwritten) && /生成|撰写/.test(operation)) ||
      (choice && index >= choice.length && /^(?:模拟|本地|手动|手工|人工|预览|演示)+$/.test(prefix.slice(choice.length))) ||
      (index >= 0 && (
        /(?:^|并|且|^已选·)(?:由我|由用户)?(?:人工|手工|手动)$/.test(prefix) ||
        (/(?:^|并|且|^已选·|^同意)(?:只|仅)(?:准备|整理)$/.test(prefix) && /^的?记录/.test(suffix)) ||
        (/^(?:已选·)?(?:i |we )?(?:agree to |will |can )?$/.test(prefix) && /^ (?:manually|locally)\b/.test(suffix)) ||
        /^(?:已选·)?(?:i |we )?(?:agree to |will |can |only )?(?:manually |simulate )$/.test(prefix) ||
        /^(?:改为|改成|可以|允许|同意)(?:本地|手动|人工|模拟)/.test(suffix)
      ))
    const targeted = target.startsWith('省略') || alternative.test(target) || /^(?:只做|仅做|改为|改成)(?:模拟|本地|手动|人工|预览)/.test(clause)
    if ((resets && !targeted) || accepted || /^(?:已选·)?(?:同意|接受)?移 除无法执行的操作$/.test(clause) || /(?:取消|撤回|不再要求)(?:原|上述|之前的)?(?:限定|要求|真实执行)$/.test(clause)) {
      demanded = mentioned = refused = false
    }
    if (accepted) continue
    if (index >= 0 && /\b(?:do not|don't) agree to omit $/.test(prefix)) continue
    if (index >= 0) {
      mentioned = !withdrawn.test(prefix) && !/无法|不能|不支持/.test(prefix)
      demanded = mentioned && (demanded || insist.test(prefix) || /^ (?:for real|directly|in production)\b/.test(suffix))
    }
    if (related && decline.test(clause) && !/不再|撤回|取消/.test(clause)) refused = true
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
  const source = normalizeSpacing(approvedWork({...brief,instruction}).replace(/(?<!\d)\.(?=\s|$)|(?=但仍?必须)/g,'。'))
    // Match the removal choice before scopeClauses splits at 移除 and loses a preceding negation.
    .replaceAll('移除无法执行的操作','移 除无法执行的操作')
  const operations = new Map<string,string>()
  for (const limit of limits) {
    for (const part of normalizeSpacing(limit.normalize('NFKC').toLowerCase()).split(/[,。.;!]/)) {
      const operation = /^(?:当前|应用|环境|预览|本应用|本工具|本地|暂)*(?:无法|不能|不支持|不会|没有权限|cannot )(?:真实|实际)?(?:执行|完成)?(.{2,})$/.exec(part)?.[1]
      if (operation && !operations.has(operation)) operations.set(operation,limit)
    }
  }
  for (const [operation,limit] of operations) {
    if (!required(source,operation,operations)) continue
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
