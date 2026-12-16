import type { AgentBrief } from '../shared/contracts.ts'

// Count distinct responsibilities once, even when a plan repeats them in acceptance checks.
const responsibilities = [
  /客户|会员|患者|学员|租户|\b(?:clients?|customers?|members?|patients?|students?|tenants?)\b/,
  /稿件|文稿|草稿|文案|文章|脚本|选题|\b(?:drafts?|articles?|scripts?|copywriting)\b/,
  /日历|排期|排班|预约|课表|\b(?:calendars?|scheduling|schedules?|appointments?|bookings?)\b/,
  /待办|任务|工单|派工|\b(?:to[ -]?dos?|tasks?|tickets?|work orders?)\b/,
  /审核|审批|审稿|\b(?:approvals?|approve|reviews?)\b/,
  /商品|产品目录|菜品|\b(?:products?|catalogs?|menus?)\b/,
  /库存|出入库|仓储|\b(?:inventory|stock|warehouses?)\b/,
  /订单|销售单|\borders?\b/,
  /采购|供应商|\b(?:procurement|suppliers?|purchasing)\b/,
  /配送|发货|物流|\b(?:shipping|deliveries|fulfillment)\b/,
  /对账|结算|账单|开票|收款|\b(?:billing|invoices?|payments?|reconciliation)\b/,
  /报表|业绩|复盘|\b(?:reports?|analytics)\b/,
]

const staticPage = /静态(?:网页|页面|网站|页|展示)|落地页|介绍页|宣传页|展示页|官网|\b(?:static (?:page|site|website)|landing page|brochure|marketing site)\b/
const narrow = /只(?:需要?|保留|做|要|留|提供)(?!本地|手动|离线)|仅(?:保留|做|需)|缩减为|不要(?:做)?(?:平台|后台)|\b(?:only (?:keep|need|build|a)|(?:calendar|waitlist|one tool) only|just (?:a|one)|scale back to|no platform)\b/
const workspace = /平台|工作台|管理系统|后台|工作区|运营中心|\b(?:platform|workspaces?|back office|management system|operations hub)\b/
const linked = /联动|互通|串联|同步更新|自动扣减|关联|\b(?:linked|connected|sync|updates?|deducts?)\b/
const multiple = /多(?:个|家|位)?(?:客户|门店|店铺|团队|部门)|\b(?:multiple|several|multi)[ -](?:clients?|customers?|stores?|teams?)\b/
const operations = /管理|运营|处理|跟踪|跟进|分配|\b(?:manage|managing|run|track|assign|handle)\b/

// A review hint only. Never infer scope from old files, selectors or a superseded request.
export function productDepth(brief: AgentBrief): 'focused' | 'platform' {
  const request = (brief.plan ?? brief.instruction).normalize('NFKC').toLowerCase()
  const feedback = request.split(/请优先采纳我的反馈:|\n(?:反馈|feedback):/).at(-1)!
  if (staticPage.test(request) || narrow.test(feedback)) return 'focused'
  if (brief.current && !/扩展|升级为|改成|新增模块|\b(?:expand|extend|turn into|upgrade)\b/.test(request)) {
    return 'focused'
  }

  const count = responsibilities.filter(pattern => pattern.test(request)).length
  const connected = linked.test(request)
  const distinctModules = /多(?:个)?(?:业务|模块|工作区)|[两三四]个模块|\b(?:multiple|multi|separate)[ -](?:(?:linked|connected) )?(?:modules?|workspaces?|departments?)\b/.test(request)
  if (distinctModules && (connected || workspace.test(request))) return 'platform'
  if (count < 2) return 'focused'
  if (workspace.test(request) || connected) return 'platform'
  if (count >= 3 && (multiple.test(request) || operations.test(request))) return 'platform'
  return 'focused'
}
