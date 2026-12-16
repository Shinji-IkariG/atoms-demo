import type { KeyboardEvent } from 'react'

export const saveKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

export function onSaveKey(e: KeyboardEvent, save: () => void) {
  if (e.nativeEvent.isComposing || e.key !== 'Enter' || (!e.metaKey && !e.ctrlKey)) return
  e.preventDefault()
  save()
}

export function stamp(id: string) {
  return ['lilac', 'peach', 'blue', 'mint'][Number.parseInt(id.slice(-2), 16) % 4]
}
