import type { AgentBrief } from '../shared/contracts.ts'
import type { Blueprint } from '../shared/intent.ts'
import { resolvedScope } from './resolved-scope.ts'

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

const staticPage = /静态(?:网页|页面|网站|页|展示)|落地页|介绍页|宣传页|展示页|官网|\b(?:static (?:page|site|website)|landing page|brochure|marketing site)\b/
const workspace = /平台|工作台|管理系统|后台|工作区|运营中心|\b(?:platform|workspaces?|back office|management system|operations hub)\b/
const linked = /联动|互通|串联|同步更新|自动扣减|关联|\b(?:linked|connected|sync|updates?|deducts?)\b/
const multiple = /(?:不同|多(?:个|家|位)?)(?:客户|门店|店铺|团队|部门)|\b(?:multiple|several|multi)[ -](?:clients?|customers?|stores?|teams?)\b/
const operations = /管理|维护|运营|处理|服务|系统|跟踪|跟进|分配|\b(?:manage|managing|run|track|assign|handle)\b/

// If an unfamiliar line of business surfaced only during design, still budget
// an independent review of the linked responsibilities. No additional features.
export function needsProductReview(brief:AgentBrief, design?:Blueprint|null) {
  if (brief.current || brief.selection || !design?.architecture) return false
  const {text,focused}=resolvedScope(brief)
  if(focused || staticPage.test(text))return false
  return (workspace.test(text) || linked.test(text)) &&
    new Set(design.architecture.modules).size>=3 && design.steps.length>=3 && design.checks.length>=2
}

// A review hint only. Never infer scope from old files, selectors or a superseded request.
export function productDepth(brief: AgentBrief): 'focused' | 'platform' {
  const { text: request, focused } = resolvedScope(brief)
  if (focused || staticPage.test(request)) return 'focused'
  if (brief.current && !/扩展|升级为|改成|新增模块|\b(?:expand|extend|turn into|upgrade)\b/.test(request)) {
    return 'focused'
  }

  // An approved multi-step design is a stronger depth hint than domain vocabulary.
  // This is only a review budget, never authority to add actions or persist extra data.
  if (brief.plan && !brief.current && (request.match(/模块分工\s*·/g)?.length??0)>=3 &&
      (request.match(/验收\s*·/g)?.length??0)>=2) return 'platform'
  const count = responsibilities.filter(pattern => pattern.test(request)).length
  const connected = linked.test(request)
  const distinctModules = /多(?:个)?(?:业务|模块|工作区)|[两三四]个模块|\b(?:multiple|multi|separate)[ -](?:(?:linked|connected) )?(?:modules?|workspaces?|departments?)\b/.test(request)
  if (distinctModules && (connected || workspace.test(request))) return 'platform'
  if (count < 2) return 'focused'
  if (workspace.test(request) || connected) return 'platform'
  if (count >= 3 && (multiple.test(request) || operations.test(request))) return 'platform'
  return 'focused'
}
