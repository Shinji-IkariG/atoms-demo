import type { AgentBrief } from '../shared/contracts.ts'

const presentation = /导航|配色|暖色|冷色|颜色|字体|字号|主题|色调|样式|布局|背景|间距|圆角|\b(?:colors?|colours?|theme|font|navigation)\b/
const replacement = /^(?:(?:首版|最终|现在|我们|我|请|先|就|这里|这次|这个工具|整个应用|本次|本轮|改成|改为)\s*)*(?:只(?:需要?|保留|做|要|留|提供)|仅(?:保留|做|需)|缩减为|改(?:成|为)|(?:please |i |we )?(?:only (?:keep|need|build|a)|just (?:a|one)|scale back to)\b)/
const exclusion = /不要|不用|不做|无需|不需要|去掉|取消掉|移除|删除|删掉|不含|排除|暂不|\b(?:without|remove|exclude|omit)\b/

// Keep the rest of the plan when a change concerns one operation. Apply an
// explicit "everything else stays" only to this sentence, never to later edits.
const preserve = /(?:其余|其他|其它|剩余|余下)[^,不无别]{0,18}(?:不变|照旧|保留|沿用|保持原样)|(?<![不要])(?:保留|沿用)其[余他]|\b(?:keep )?(?:everything else|all other .{0,24}) (?:the same|unchanged)\b/
const duration = /^(最近|近|过去)?\s*[一二两三四五六七八九十百\d]+\s*个?(?:小时|天|日|周|月|季度|年)/
const datedRecords = /^\d{4}-\d{1,2}-\d{1,2}\s*(?:之|以)?[前后]的?(?:记录|日志|数据)/
const recentRecords = /^(?:the )?(?:last|past) \d+ (?:days?|weeks?|months?|years?) of (?:records|logs|data)\b/
const local = /^(?:在?本地|手动|人工|离线|按日期|在页面|到期|在浏览器|按.{1,12}(?:汇总|统计|分组|筛选|排序|对比|比较|计算|展示|显示))/

export function* scopeClauses(source:string) {
  for (const sentence of source.split(/请优先采纳我的反馈:|\n(?:反馈|feedback):|[。;!\n]/)) {
    const keep = preserve.test(sentence)
    for (const raw of sentence.split(/,|(?=不要|不需要|去掉|移除|删掉)/)) {
      const value = raw.trim()
      const clause = value.replace(/^(?:范围|处理方式)\s*·\s*/, '')
      if (!clause) continue
      const change = replacement.exec(clause)
      const whole = /整个应用|缩减为|只做|仅做|(?:单页|小工具|计算器)$/.test(clause)
      const target = change ? clause.slice(change[0].length).trim() : ''
      const period = duration.exec(target)
      // “仅保留30天” limits retention; “改成30天健身计划” replaces the product.
      const retention = (period && (period[1] || change?.[0].endsWith('留'))) ||
        (/保留$/.test(change?.[0] ?? '') && datedRecords.test(target)) ||
        (change?.[0].endsWith('only keep') && recentRecords.test(target))
      const resets = !!change && !keep && (whole || (!retention && !local.test(target))) &&
        !presentation.test(clause) && !/^(?:只要|只需)把/.test(clause)
      yield { value, clause, resets, focused:resets && !/改成|改为/.test(change[0]) }
    }
  }
}

// Apply later edits to earlier mentions, including repetitions in acceptance criteria.
export function resolvedScope(brief: AgentBrief) {
  const source = (brief.plan ?? brief.instruction).normalize('NFKC').toLowerCase()
  let text = ''
  let focused = false
  for (const {clause,resets,focused:single} of scopeClauses(source)) {
    if (presentation.test(clause) && /^(?:请)?(?:只要|只需|仅需|改为|改成|改用|调整|只改|only )/.test(clause)) continue
    if (resets) {
      text = ''
      focused = single
    }
    // A later explicit expansion can lift a single-tool limit without losing the
    // earlier deliverable (for example, adding another output to a single article).
    if (/^(?:请|现在|这次|本次|我想|希望|再)*(?:升级|扩展|扩充)(?:成|为|到).{0,30}(?:工作台|工作区|平台|系统|多模块)/.test(clause)) focused = false
    if (/不要(?:做)?(?:平台|后台)|\b(?:no platform|(?:calendar|waitlist|one tool) only)\b/.test(clause)) focused = true
    const remove = exclusion.exec(clause)
    if (!remove || /支持删除|可删除|批量删除/.test(clause)) {
      text += ' ' + clause
      continue
    }
    text += ' ' + clause.slice(0, remove.index)
    const [removed = '', kept] = clause.slice(remove.index + remove[0].length).split(/(?:但|仍)?保留|\bbut keep\b/)
    for (const item of removed.split(/、|以及|和|与|及|\band\b/)) {
      const term = item.trim().replace(/(?:管理|模块|功能|列表|工作区)+$/, '')
      if (term) text = text.replaceAll(term, ' ')
    }
    if (kept) text += ' ' + kept
  }
  return { text, focused }
}
