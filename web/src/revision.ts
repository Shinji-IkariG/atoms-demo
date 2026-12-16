export const feedbackLabel = '请优先采纳我的反馈：'
const revisionLead = '请基于以下范围、已答内容和修改意见重新拟定首版方案，优先满足修改意见。\n'
export const cardLead = '请按以下正文和已答内容重新拟定计划。\n'
export const revisionRequest = (body:string) => revisionLead + body

// The summary is for display only. Retain the exact submitted text in the history.
export function revisionSummary(text:string) {
  if (!text.startsWith(revisionLead) && !text.startsWith(cardLead)) return ''
  const marker = '\n' + feedbackLabel
  const offset = text.lastIndexOf(marker)
  if (offset >= 0) return text.slice(offset + marker.length).trim()
  return text.slice(text.indexOf('\n') + 1).trim().split('\n')[0] || '根据已编辑的内容重拟方案'
}
