import type { Blueprint } from '../shared/intent.ts'
import { scopeClauses } from './resolved-scope.ts'

const history = /历史|过往|往期|以往|归档|旧记录|\b(?:history|historical|past records)\b/
const filter = /筛选|过滤|条件检索|按.{1,8}(?:查找|查询|检索)|\bfilters?(?:ed|ing)?\b/
const day = /按(?:自然)?(?:天|日期|日(?!历))|逐日|每天|每日|分日|\b(?:daily|(?:by|per|each) (?:day|date))\b/
const aggregate = /汇总|统计|合计|小计|求和|总额|总数|总量|计数|均值|平均值|\b(?:totals?|summar(?:y|ies|ize)|aggregate|counts?|sums?|averages?)\b/
const separate = /、|以及|同时|并且|并(?=查看|显示|展示|支持)|\band\b/
const excluded = /不要|不用|去掉|取消|移除|不做|不再|暂不|无需|不需要|不支持|不提供|\b(?:no|without|remove|omit|exclude)\b/

// Keep both halves of an operation together. A history tab and an unrelated
// catalog filter (or date sorting and a grand total) are insufficient.
function operations(part: string) {
  const past = history.test(part)
  const narrow = filter.test(part)
  const daily = day.test(part.replace(/按日期(?:排序|筛选|过滤)|每[日天]提醒/g, ''))
  const summary = aggregate.test(part)
  return { past, narrow, daily, summary }
}

// Companion to dropsRequirement in the existing complex-draft review gate.
// Pass the approved instruction and its resolved scope, never the original brief.
export function dropsCollectionRequirement(instruction: string, effective: string, draft: Blueprint) {
  let needsFilter = false
  let needsDaily = false
  const scope = effective.normalize('NFKC').toLowerCase()
  for (const { clause, resets } of scopeClauses(instruction.normalize('NFKC').toLowerCase())) {
    if (resets) {
      needsFilter = false
      needsDaily = false
    }
    if (clause.includes('?')) continue
    for (const part of clause.split(separate).map(s => s.trim())) {
      const { past, narrow, daily, summary } = operations(part)
      if (excluded.test(part)) {
        if (narrow || past) needsFilter = false
        if (summary) needsDaily = false
      } else if (scope.includes(part)) {
        needsFilter ||= past && narrow
        needsDaily ||= daily && summary
      }
    }
  }
  if (!needsFilter && !needsDaily) return false
  const a = draft.architecture
  const lines = [...draft.steps, ...draft.checks, draft.storage, ...(a?.modules ?? []), a?.flow ?? '']
  for (const line of lines) {
    for (const part of line.normalize('NFKC').toLowerCase().split(/[。;,!\n→]/).flatMap(s => s.split(separate))) {
      if (excluded.test(part) || part.includes('?')) continue
      const { past, narrow, daily, summary } = operations(part)
      if (narrow && (past || /记录|明细|流水|日志|\brecords?\b/.test(part))) needsFilter = false
      if (daily && summary) needsDaily = false
    }
  }
  return needsFilter || needsDaily
}
