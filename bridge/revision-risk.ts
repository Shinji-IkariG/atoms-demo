import type { AgentBrief } from '../shared/contracts.ts'
import { needsProductReview } from './product-depth.ts'
import { resolvedScope } from './resolved-scope.ts'

export function needsRevisionReview(brief: AgentBrief) {
  if (!brief.current || brief.selection) return false
  // Evaluate the change alone. Old plans and the resulting architecture can
  // describe an entire platform even when only a label changed.
  const presentation = /按钮(?:改名|大小|位置|文字|宽度|图标|换成|改成)|静态指标|标题|颜色|配色|排版|布局|间距|字号|圆角|文案|样式|控件位置|\b(?:colou?rs?|layout|spacing|font|style|title|label|static metric)\b/
  const instruction = brief.instruction.normalize('NFKC').toLowerCase()
    .replace(/(?:不要|不能|不得|别)重复/g, '防止重复')
    .replace(/不要(?=(?:记|算|扣|收)两次)/g, '别')
    .replace(/\bwithout (?=\w+ twice\b|double[- ]|duplicat)/g, 'prevent ')
    .split(/[,。;!\n]|\.\s+|\band then\b|同时(?=重算|更正|纠正|撤销)/)
    .filter(part => !presentation.test(part)).join('。')
  const change = { ...brief, instruction, current: null, plan: undefined }
  const { text } = resolvedScope(change)

  // Without a design this checks the existing consistency rules only.
  if (needsProductReview(change)) return true
  const correction = /纠正|更正|修正|冲正|撤销|补录|补签|修改已|\b(?:correct|reverse|undo|backfill)\b/
  const recalculate = /重算|重新计算|重新统计|重新汇总|重计|\b(?:recalculate|recompute|recount|recalc)\b/
  const write = /写入|保存|提交|导入|入账|扣减|扣款|发放|更新|删除|确认|转账|\b(?:write|save|submit|import|post|deduct|update|delete)\b/
  const many = /批量|多条|多笔|跨模块|同时更新|同步更新|联动更新|同步写入|自动扣减|联动扣减|\b(?:bulk|batch|multiple records|across modules)\b/
  const once = /去重|防重|防止重复(?:记|算|收|加|生成)|幂等|重复(?:保存|提交|写入|入账|扣|计|发放)|只(?:计|扣|写入)一次|\b(?:deduplicat\w*|duplicates?|idempoten\w*|exactly once)\b/
  // A single persisted edit or derived total can invalidate existing data.
  const record = /一笔|这笔|那笔|上笔|记录|订单|账单|流水|交易|出入库|打卡|考勤|已(?:确认|保存|提交|入账|完成|结算)|\b(?:posted|confirmed|saved|records?|entries|entry|transactions?|payments?|orders?|bookings?|invoices?)\b/
  const edit = /纠正|更正|修正|冲正|补录|补签|修改|改为|改成|改错|\b(?:correct|edit|amend|backfill|change)\b/
  const aggregate = /汇总|合计|总(?:数|额|量|计|分)|余额|结余|剩余|额度|库存|积分|金额|统计|\b(?:totals?|balances?|stock|inventory|quota|points|summary|aggregates?)\b/
  const undo = /撤销|撤回|取消|作废|退回|回滚|\b(?:undo|reverse|cancel|void|roll back)\b/
  const restore = /恢复|返还|退还|释放|还回|加回|回补|\b(?:restore|refund|release|return|credit)\b/

  // A retry guard often names the effect without a separate write verb.
  const retry = /重试|再试|点两次|点两下|连点|双击|重复点击|再提交|\b(?:retr(?:y|ies|ied|ying)|double[- ]clicks?|resubmit)\b/
  const singleEffect = /只(?:能)?(?:记|算|计|扣|收|加|生成|保留)(?:入|算)?一(?:次|笔|条)|(?:别|不|不能)(?:记|算|扣|收)两次|\b(?:only (?:\w+ )?once|(?:charg|sav|count|deduct|post|submit|creat)\w* twice|double[- ]charg\w*)\b/
  const guardedEffect = /防止重复(?:记账|扣款|入账|计费|计数|提交|写入)|\bdeduplicat\w* (?:submissions|payments|transactions)\b/
  return guardedEffect.test(text) ||
    (record.test(text) && edit.test(text)) ||
    (recalculate.test(text) && (correction.test(text) || aggregate.test(text))) ||
    (undo.test(text) && restore.test(text)) ||
    (retry.test(text) && (once.test(text) || singleEffect.test(text))) ||
    (write.test(text) && (many.test(text) || once.test(text) || singleEffect.test(text)))
}
