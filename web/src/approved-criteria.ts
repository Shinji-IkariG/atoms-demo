import { feedbackLabel } from './revision.ts'

// Only the exact text sent with this build counts. Do not revive the initial
// outline, unselected questions or criteria from another version.
export function approvedCriteria(submitted?: string | null) {
  if (!submitted) return []
  const items = new Set<string>()
  for (const row of submitted.split(/\r?\n/)) {
    const trimmed = row.trim()
    if (trimmed.startsWith(feedbackLabel)) break
    const item = /^验收\s*·\s*(.+)$/u.exec(trimmed)?.[1]?.trim()
    if (item) items.add(item)
  }
  return [...items]
}

export function requestFix(version:number, items:string[]) {
  return [
    '请按第 ' + version + ' 版中我标记未达到的验收项修正应用。',
    ...items.map((item,i)=> (i+1) + '. ' + item),
    '只处理这些差距，保留现有数据和其他功能。请提供可在预览中复测的步骤。',
  ].join('\n')
}
