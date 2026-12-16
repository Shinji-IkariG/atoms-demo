import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Hammer, ListChecks } from 'lucide-react'
import type { Mode } from '../../shared/contracts.ts'

const choices = [
  { key: 'build', name: '构建', detail: '需求清楚就直接生成，关键操作不明时可能先问', icon: Hammer },
  { key: 'plan', name: '计划', detail: '先出可编辑的方案，确认后再构建', icon: ListChecks },
] as const
const homeDetails = {
  build: '先看方案，可修改或一键批准并构建',
  plan: '生成计划，逐项编辑并回答问题，确认后再构建',
}
type Props = { value: Mode, change: (mode: Mode) => void, disabled?: boolean, home?: boolean }
export function ModeMenu({ value, change, disabled, home }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const item = choices.find(x => x.key === value)!
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return <div ref={ref} className="mode-wrap" onKeyDown={e => {
    if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus() }
  }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <button className="tool mode-trigger" type="button" disabled={disabled} aria-expanded={open}
      title={home ? homeDetails[value] : item.detail} aria-label={'创作模式，当前为' + item.name} onClick={() => setOpen(!open)}>
      <item.icon size={16}/>{item.name}<ChevronDown size={13}/>
    </button>
    {open && <div className="mode-options" role="group" aria-label="选择创作模式">
      {choices.map(({ key, name, detail, icon: Icon }) => <button key={key} type="button" aria-pressed={key === value}
        onClick={() => { change(key); setOpen(false); ref.current?.querySelector('button')?.focus() }}>
        <Icon size={17}/><span><b>{name}</b><small>{home ? homeDetails[key] : detail}</small></span>{key === value && <Check size={15}/>}
      </button>)}
    </div>}
  </div>
}
