// Operational notices stay outside the proposal text and editable approval.
export const incompleteDesign = '时间不足，方案未完成二次复核。请核对后再批准。'

export function noticeFirst(notice: string, notes: string) {
  const text = [notice.trim(),notes.trim()].filter(Boolean).join(' ')
  if (text.length <= 180) return text
  // The UI and PostgreSQL contract use UTF-16 units. Don't leave half an emoji.
  return text.slice(0,179).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + '…'
}
