import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { resolvedScope, scopeClauses } from './resolved-scope.ts'

// Count distinct responsibilities once, even when a plan repeats them in acceptance checks.
const responsibilities = [
  /客户|会员|患者|学员|租户|\b(?:clients?|customers?|members?|patients?|students?|tenants?)\b/,
  /长文|图文|口播|稿件|文稿|草稿|文案|文章|脚本|选题|\b(?:drafts?|articles?|scripts?|copywriting)\b/,
  /日历|排期|排班|预约|课表|\b(?:calendars?|scheduling|schedules?|appointments?|bookings?)\b/,
  /待办|任务|工单|报修|\b(?:to[ -]?dos?|tasks?|tickets?|work orders?)\b/,
  /派工|派单|调度/,
  /领料|用料/,
  /维修过程|维修记录|检修|返修/,
  /审核|审批|审稿|\b(?:approvals?|approve|reviews?)\b/,
  /商品|产品目录|菜品|\b(?:products?|catalogs?|menus?)\b/,
  /库存|出入库|仓储|\b(?:inventory|stock|warehouses?)\b/,
  /订单|销售单|\borders?\b/,
  /采购|供应商|\b(?:procurement|suppliers?|purchasing)\b/,
  /配送|发货|物流|\b(?:shipping|deliveries|fulfillment)\b/,
  /对账|结算|账单|开票|收款|\b(?:billing|invoices?|payments?|reconciliation)\b/,
  /班级|学期|课次|场次|容量|名额|\b(?:cohorts?|capacity|sessions?|enrollments?)\b/,
  /候补|等位|\b(?:waitlists?|queue|standby)\b/,
  /到课|出勤|签到|\b(?:attendance|check[- ]?in)\b/,
  /授课|作业|任务书|布置|\b(?:assignments?|coursework|exercises?)\b/,
  /催交|欠交|补交|交付|退回|退货|\b(?:submissions?|resubmit|returns?|refunds?)\b/,
  /评语|反馈|点评|批改|\b(?:feedback|evaluations?)\b/,
  /洽谈|报价|商机|销售线索|\b(?:quotations?|opportunities|pipeline|quotes?)\b/,
  /回访|跟进记录|联系历史|\b(?:follow[- ]?ups?|contacts?)\b/,
  /应收|应付|逾期|欠款|\b(?:overdue|outstanding|balances?|receivables?)\b/,
  /报表|业绩|复盘|\b(?:reports?|analytics)\b/,
]

const staticPage = /静态(?:网页|页面|网站|页|展示)|落地页|介绍页|宣传页|展示页|\b(?:static (?:page|site|website)|landing page|brochure|marketing site)\b/
const workspace = /平台|工作台|管理系统|后台|工作区|运营中心|\b(?:platform|admin (?:panel|dashboard|console)|workspaces?|back office|management system|operations hub)\b/
const linked = /联动|互通|串联|同步更新|自动扣减|关联|\b(?:linked|connected|sync|updates?|deducts?)\b/
const multiple = /(?:不同|多(?:个|家|位)?)(?:客户|门店|店铺|团队|部门)|\b(?:multiple|several|multi)[ -](?:clients?|customers?|stores?|teams?)\b/
const operations = /管理|维护|运营|处理|服务|系统|跟踪|跟进|分配|\b(?:manage|managing|run|track|assign|handle)\b/

const publicSite = /官网|\b(?:official (?:web)?site|official web site|public website|company website)\b/
const administration = /后台|管理端|运营端|\b(?:admin(?:istration)?|back[ -]?office|backend)\b/
const showcase = /介绍|展示|宣传|讲解|\b(?:showcas\w*|describ\w*|highlight\w*|promot\w*|explaining|about)\b/
const separateAdmin = /(?:和|与|另建|配套|同时|提供|搭建|开发|\s)(?:运营|管理)?后台(?:负责|管理|处理|接收|同步|维护|联动)|\b(?:and|with|plus) (?:an? )?(?:admin|back office)\b/
const narrow = /单个工具|不涉及后台|不做后台|不含后台|\b(?:no|not|no need for) (?:an? )?(?:admin|backend|platform)\b/
const edit = /^(?:(?:请|本次|本轮|这次|现在|先|帮我)\s*)*(?:只改|仅修改|仅调整|只用来|(?:please )?(?:only|just) (?:change|edit|fix)\b)/
const ownership = /自己|本人|名下|负责的|分配给|\b(?:their own|assigned to them)\b/

// resolvedScope joins clauses, losing the subject boundary of an edit command.
function targetedEdit(brief: AgentBrief) {
  const source = (brief.plan ?? brief.instruction).normalize('NFKC').toLowerCase()
  let targeted = false
  for (const { clause, resets } of scopeClauses(source)) {
    if (resets) targeted = false
    for (const sentence of clause.split(/\.\s+/)) {
      if (edit.test(sentence) && !ownership.test(sentence)) targeted = true
    }
  }
  return targeted
}

// A game may be the merchandise or the subject of an operations dashboard.
const gameTask = /小游戏(?=$|[\s、:,.!?]|玩法|玩家|模拟|包含|支持|要求|里|中)|\b(?:mini[ -]?game|platformer|game)\b(?=$|[.:,!?]|\s+(?:with|where|in|about|that|featuring|based|for|to|using|on|of|simulating)\b)/

// Look for a journey across records, not a list of controls on one record.
function lifecycle(text: string) {
  const records = /多个|多口|多座|多批|不同|每(?:个|一|口|座|批)|各个|\b(?:each|every|multiple|several|per)\b/.test(text)
  const route = /从.{1,70}(?:经过|到|至)|贯穿|全流程|全周期|→.+→|\b(?:from .{1,90}(?:through|to)|throughout|end[ -]to[ -]end|lifecycle)\b/.test(text)
  const closure = /归档|结案|移交|\b(?:archiv\w*|closeout|handover|completion)\b/.test(text)
  const stages = /、.{1,40}(?:、|和|及)|\p{Script=Han} \p{Script=Han}{2,16} \p{Script=Han}|阶段|环节|\b(?:stages?|phases?|then|and)\b/u.test(text)
  const context = workspace.test(text) || operations.test(text) || linked.test(text)
  return context &&
    ((records && route) || (closure && (route || stages) && (records || workspace.test(text))))
}

// Reports can name linked modules or describe a correction without authorizing it.
// Keep independent writes when only the receiving view is read-only.
function observational(text: string) {
  const [goal = ''] = text.split('【应用设计】', 1)
  const passive = /预览|只读|仅供查看|只能查看|指南|说明|讲解|展示|查看|统计|显示|列出|\b(?:read[ -]only|view[ -]only|guide|view(?= (?:the|a|an|all|only|how) )|explain|glossary|preview|display|show|list|highlight|statistics|how to)\b/
  if (!passive.test(goal)) return false
  const action = /维护|联动|回补|出库|入库|发放|扣减|登记|录入|导入|修改|更正|修正|取消|撤销|撤回|提交|扣库存|核销|重算|管理|\b(?:edit|change|submit|save|import|correct|cancel|undo|reverse|recalculate|manage|update|backfill)\b/
  const resultView = /(?:后|并|再)(?:展示|查看|统计|显示|预览)|\b(?:and|then) (?:display|show|view|preview)\b/
  return !goal.split(/\.\s+|(?<=\p{Script=Han})\s+|\bbut\b|但/u).some(part => {
    // A guide can quote the whole sequence, including the result view.
    if (/说明|指南|讲解|\b(?:guide|explain|how to)\b/.test(part)) return false
    const beforeView = part.split(resultView, 1)[0]!
    return action.test(beforeView) && !passive.test(beforeView)
  })
}

function reviewScope(brief: AgentBrief) {
  const { text: resolved, focused } = resolvedScope(brief)
  // Keep prohibitions on double counting, but discard explicitly excluded actions.
  const text = brief.current ? resolved : resolved.replace(
    /(?:禁止|不允许|不支持|不得|不再|不(?=取消|重算|修改|联动|同步|防重|去重))(?!重复)[^但\s]*|\b(?:do not|don't|never|no) (?:cancel|edit|change|import|undo|reverse|correct|update|recompute|recalculate|sync|link|linked|bulk|batch)\b[^.]*?(?=\bbut\b|\.|$)/g, ' ')
  if (focused || brief.selection || narrow.test(text) || staticPage.test(text)) return null
  if (gameTask.test(text) || targetedEdit(brief)) return null
  if (!brief.current && observational(text)) return null
  const journey = lifecycle(text)
  const connected = linked.test(text)
  const count = responsibilities.filter(pattern => pattern.test(text)).length
  const site = publicSite.test(text)
  if (site) {
    // A site describing an admin product is still a public deliverable.
    if (!administration.test(text) || (showcase.test(text) && !separateAdmin.test(text)) ||
        !(journey || connected || (count >= 2 && operations.test(text)))) return null
  }
  const operational = workspace.test(text) || site
  return { text, journey, connected, count, operational }
}

// A single workflow can affect many records or apply the same effect twice.
function needsConsistencyReview(text: string) {
  const batch = /批量|成批|整批|多笔|多条|\b(?:bulk|batch|selected)\b/.test(text)
  const correction = /补签|补录|更正|纠错|修正|冲正|撤销|撤回|回滚|\b(?:correct(?:ions?|ed|ing)?|backfill|reverse|undo|roll back|replace)\b/.test(text)
  const effect = /出入库|出库|入库|扣减|扣款|扣除|退款|转账|核销|发放|\b(?:stock movements?|deduct\w*|debits?|charges?|refunds?|transfers?|redeem\w*)\b/.test(text)
  const write = /导入|入账|提交|写入|登记|录入|修改|保存|\b(?:imports?|postings?|submit|writes?|edit|save|register|change)\b/.test(text)
  const once = /防重|去重|幂等|重复(?:提交|扣|计|发|入账|处理)|只生效一次|不能多算|\b(?:idempoten\w*|duplicates?|twice|double[ -]?(?:count|charg|deduct)\w*|exactly once|deduplicat\w*)\b/.test(text)
  if (effect && (correction || once)) return true
  if (once && (write || correction)) return true

  const aggregate = /(?:重算|重新计算|更新|重计|同步|刷新).{0,24}(?:结存|库存|余额|人数|合计|总额|总数|余量|余票|余位|可借量|累计|积分)|(?:累计|余额|总数|库存)随之变化|\b(?:recalculate|recompute|update|refresh|reconcile|recount|sync)\b.{0,50}\b(?:balances?|stock|inventory|headcounts?|attendance|totals?|counts?|availability|points?)\b/.test(text)
  const cancellation = /取消|\bcancel\b/.test(text)
  if (aggregate && (batch || correction || write || cancellation)) return true

  const shared = /(?:读取|显示|展示|查看|同步|反映).{0,12}同一|(?:两个|多个|各)(?:视图|页面|模块).{0,10}(?:反映|同步|恢复)|\b(?:read|view|show|reflect|share|display) the same (?:value|availability|balance|status|record|count|data)\b/.test(text)
  return shared && (write || correction || cancellation || /\b(?:update|release)\b/.test(text))
}

// If an unfamiliar line of business surfaced only during design, still budget
// an independent review of the linked responsibilities. No additional features.
export function needsProductReview(brief: AgentBrief, design?: Blueprint | null) {
  if (brief.current) return false
  const scope = reviewScope(brief)
  if (!scope) return false
  const { text, journey, connected, count, operational } = scope
  if (needsConsistencyReview(text)) return true
  if (!design?.architecture) return false
  const singleEntry = /(?:登记|录入|记录|\b(?:register|log|record) )[^、]{1,24}$/.test(text) && !/、|\band\b/.test(text)
  const controls = /筛选|搜索|导出|排序|增删改查|\b(?:filter|search|export|sort|crud)\b/.test(text)
  if ((controls || singleEntry) && !journey && !connected && count < 2) return false
  return (operational || connected || journey) &&
    new Set(design.architecture.modules).size >= 3 && design.steps.length >= 3 && design.checks.length >= 2
}

// A review hint only. Never infer scope from old files, selectors or a superseded request.
export function productDepth(brief: AgentBrief): 'focused' | 'platform' {
  const scope = reviewScope(brief)
  if (!scope) return 'focused'
  const { text: request, journey, count, connected, operational } = scope
  if (brief.current && !/扩展|升级为|改成|新增模块|\b(?:expand|extend|turn into|upgrade)\b/.test(request)) {
    return 'focused'
  }

  // An approved multi-step design is a stronger depth hint than domain vocabulary.
  // This is only a review budget, never authority to add actions or persist extra data.
  if (brief.plan && !brief.current && (request.match(/模块分工\s*·/g)?.length??0)>=3 &&
      (request.match(/验收\s*·/g)?.length??0)>=2) return 'platform'
  if (journey) return 'platform'
  const distinctModules = /多(?:个)?(?:业务|模块|工作区)|[两三四]个模块|\b(?:multiple|multi|separate)[ -](?:(?:linked|connected) )?(?:modules?|workspaces?|departments?)\b/.test(request)
  if (distinctModules && (connected || operational)) return 'platform'
  if (count < 2) return 'focused'
  if (operational || connected) return 'platform'
  if (count >= 3 && (multiple.test(request) || operations.test(request))) return 'platform'
  return 'focused'
}
