import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview } from './product-depth.ts'
import { resolvedScope } from './resolved-scope.ts'

export function needsRevisionReview(brief: AgentBrief) {
  if (!brief.current || brief.selection) return false
  // Evaluate the change alone. Old plans and the resulting architecture can
  // describe an entire platform even when only a label changed.
  const presentation = /颜色|配色|排版|布局|间距|字号|圆角|文案|样式|按钮位置|按钮改名|按钮大小|按钮文字|按钮宽度|按钮图标|控件位置|\b(?:colou?rs?|layout|spacing|font|style|label)\b/
  const instruction = brief.instruction.normalize('NFKC').toLowerCase()
    .split(/[,。;!\n]/).filter(part => !presentation.test(part)).join('。')
    .replace(/(?:不要|不能|不得)重复/g, '防止重复')
  const change = { ...brief, instruction, current: null, plan: undefined }
  const { text } = resolvedScope(change)

  // Without a design this checks the existing consistency rules only.
  if (needsProductReview(change)) return true
  const correction = /更正|修正|冲正|撤销|补录|补签|修改已|\b(?:correct|reverse|undo|backfill)\b/
  const recalculate = /重算|重新计算|重新统计|重计|\b(?:recalculate|recompute|recount)\b/
  const write = /写入|保存|提交|导入|入账|扣减|扣款|发放|更新|删除|确认|转账|\b(?:write|save|submit|import|post|deduct|update|delete)\b/
  const many = /批量|多条|多笔|跨模块|同时更新|同步更新|联动更新|同步写入|自动扣减|联动扣减|\b(?:bulk|batch|multiple records|across modules)\b/
  const once = /去重|防重|幂等|重复(?:保存|提交|写入|入账|扣|计|发放)|只(?:计|扣|写入)一次|\b(?:deduplicat\w*|duplicates?|idempoten\w*|exactly once)\b/
  return (correction.test(text) && recalculate.test(text)) ||
    (write.test(text) && (many.test(text) || once.test(text)))
}
