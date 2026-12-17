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

// Reuse only matching whole lines at the join. The same phrase elsewhere may be intentional.
export function mergePriorFeedback(current:string, prior:string) {
  if (!current) return prior
  const lines = current.split('\n')
  const next = prior.split('\n')
  const blank = next.findIndex(line => !line.trim())
  const limit = Math.min(lines.length, blank < 0 ? next.length : blank)
  for (let size = limit; size > 0; size--) {
    if (lines.slice(-size).every((line, index) => line === next[index])) {
      return [current, ...next.slice(size)].join('\n')
    }
  }
  return current + '\n' + prior
}
