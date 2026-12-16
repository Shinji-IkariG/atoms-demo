import type { AgentBrief } from '../shared/contracts.ts'
import { resolvedScope } from './resolved-scope.ts'

export function domainLens(brief: AgentBrief): string {
  const { text } = resolvedScope(brief)
  const hints: string[] = []
  const content = /品牌|营销|公众号|社媒|短视频|\b(?:brands?|marketing|social media)\b/.test(text)
    && /内容|长文|图文|口播|稿件|文案|脚本|选题|推文|文章|\b(?:content|copywriting|scripts?|posts?)\b/.test(text)
  const clientWriting = /客户|\bclients?\b/.test(text)
    && /长文|图文|口播|稿件|文案|视频脚本|内容运营|\b(?:copywriting|posts?|content calendar)\b/.test(text)
  if (content || clientWriting) {
    hints.push('内容运营按客户或品牌关联素材与稿件。事实可追溯到用户提供的原文或来源，缺证据的主张标待核实。按所需体裁写作，长文有论点、段落与依据，社媒短帖有切入点与行动引导，视频脚本按镜头区分画面、口播与时长。同一素材的不同稿件独立编辑，改稿后核对其他稿件和客户不受影响。')
    if (/日历|排期|待办|发布|效果|复盘|calendar|schedul|publish|analytics/.test(text)) {
      hints.push('日历和待办引用同一稿件，改期同步更新关联安排。审稿、实际发布与效果回填按需独立操作。排期到点不代表已执行，实际时间与发布凭据另记，效果按渠道、统计期和数据来源归属，未采集不算零。')
    }
  }
  if (/生成式(?:搜索|引擎)|ai\s*(?:搜索|回答|答案)|\b(?:geo|generative engine|ai search)\b/.test(text)
    && /可见性|提及|引用|品牌曝光|优化|visibility|mentions?|citations?|optimization/.test(text)) {
    hints.push('衡量生成式引擎可见性时，按品牌、问题、引擎和日期留存实际回答样本与引用链接。区分品牌提及和来源被引用，比例注明有效样本分母，无样本不出分数。优化建议不能当作实测提升。')
  }
  const queue = /候补|等位|排队|\bwait(?:ing)?[ -]?list\b/.test(text)
  const booking = /预约|预订|\b(?:bookings?|appointments?|reservations?)\b/.test(text)
  if ((queue || booking) && (queue && booking || /登记|报名|名额|时段|满员|取消|排号|加入|管理|register|sign[ -]?up|join|slots?|capacity/.test(text))) {
    if (booking) hints.push('预约按资源与时段校验名额，确认才占用，取消只释放一次。验证满额时不会超订。')
    if (queue) hints.push('候补登记按同一对象和登记凭证防重复，匿名时不收集身份信息，保留顺序与退出状态。若涉及名额，空缺按规则递补，候补与正式确认分开，验证退出者被跳过。')
  }
  if (/客户|商机|销售线索|\b(?:crm|leads?|customers?|clients?)\b/.test(text)
    && /跟进|回访|联系记录|销售阶段|follow[ -]?up|pipeline/.test(text)) {
    hints.push('客户跟进按客户保留历次联系时间与结果，下一次跟进日期和动作单独安排。完成回访时保留历史，验证改期后逾期统计同步变化。')
  }
  if (/库存|存货|进销存|\b(?:inventory|stock)\b/.test(text)
    && /店铺|商品|仓库|管理|盘点|补货|出库|入库|进货|销售|\b(?:sku|shop|store|warehouse|restock|products?|management)\b/.test(text)) {
    hints.push('库存按商品规格关联出入库流水，结存由期初和实际变动计算。计划补货不增加现货。验证入库后可用量更新，超量出库按业务规则拦截或提示，重复提交不重复扣减。')
  }
  if (/报修|维修工单/.test(text) && /派单|派工/.test(text)) {
    hints.push('派单关联原报修单，改派保留历史。验证改派后原负责人和新负责人的待处理数量同步变化。')
    if (/领料|用料/.test(text)) hints.push('逐单记录领料数量，重复提交不重复计料。')
    if (/验收/.test(text)) hints.push('维修完工不自动通过验收。验证退回返修后保留原维修结果并可复验。')
  }
  if (!hints.length) return ''
  const boundary = '外部执行或采集能力不足时明确限制，未经同意不启用替代方式，方案已批准则不再追问。'
  return ['仅采纳当前需求涉及的规则，缩减反馈优先，单项任务保持单项。多环节共用业务记录，逐步验证操作后的数据变化。保持既有权限和分享范围，不伪造结果。' + boundary, ...hints].join('\n')
}
