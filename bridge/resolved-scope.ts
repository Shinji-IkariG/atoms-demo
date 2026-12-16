import type { AgentBrief } from '../shared/contracts.ts'

const presentation = /导航|配色|暖色|冷色|颜色|字体|字号|主题|色调|样式|布局|背景|间距|圆角|\b(?:colors?|colours?|theme|font|navigation)\b/
const replacement = /^(?:(?:首版|最终|现在|我们|我|请|先|就|这里|这次|这个工具|整个应用|本次|本轮|改成|改为)\s*)*(?:只(?:需要?|保留|做|要|留|提供)|仅(?:保留|做|需)|缩减为|改(?:成|为)|(?:please |i |we )?(?:only (?:keep|need|build|a)|just (?:a|one)|scale back to)\b)/
const exclusion = /不要|不用|不做|无需|不需要|去掉|取消掉|移除|删除|删掉|不含|排除|暂不|\b(?:without|remove|exclude|omit)\b/

// Apply later edits to earlier mentions, including repetitions in acceptance criteria.
export function resolvedScope(brief: AgentBrief) {
  const source = (brief.plan ?? brief.instruction).normalize('NFKC').toLowerCase()
  let text = ''
  let focused = false
  for (const section of source.split(/请优先采纳我的反馈:|\n(?:反馈|feedback):/)) {
    for (const raw of section.split(/[,。;!\n]|(?=不要|不需要|去掉|移除|删掉)/)) {
      const clause = raw.trim().replace(/^(?:范围|处理方式)\s*·\s*/, '')
      if (!clause) continue
      if (presentation.test(clause) && /^(?:请)?(?:只要|只需|仅需|改为|改成|改用|调整|只改|only )/.test(clause)) continue
      const change = replacement.exec(clause)
      // A restriction on one operation (e.g. 排期只需本地显示) does not replace the product.
      if (change && !/^(?:在?本地|手动|人工|离线|按日期|在页面|到期|在浏览器)/.test(clause.slice(change.index + change[0].length).trim())) {
        text = ''
        focused = !/改成|改为/.test(change[0])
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
      const [removed = '', kept] = clause.slice(remove.index + remove[0].length).split(/(?:但|仍)?保留/)
      for (const item of removed.split(/、|以及|和|与|及|\band\b/)) {
        const term = item.trim().replace(/(?:管理|模块|功能|列表|工作区)+$/, '')
        if (term) text = text.replaceAll(term, ' ')
      }
      if (kept) text += ' ' + kept
    }
  }
  return { text, focused }
}
