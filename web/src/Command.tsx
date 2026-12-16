import { useEffect, useRef, useState } from 'react'
import { CornerDownLeft, FilePlus2, Folder, Palette, Search, Star } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { projectURL } from './client.ts'
import { saveKey } from './ui.ts'

export function Command({ projects, closeMenu }: { projects: Project[], closeMenu: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [term, setTerm] = useState('')
  const [index, setIndex] = useState(0)
  const actions = [
    { name: '新建项目', href: '/#new', icon: FilePlus2 },
    { name: '全部项目', href: '/projects', icon: Folder },
    { name: '已收藏', href: '/projects?favorites=1', icon: Star },
    { name: '浏览风格', href: '/?styles=all#styles', icon: Palette },
    ...projects.map(p => ({ name: p.title, href: projectURL(p.id), icon: Folder })),
  ].filter(item => item.name.toLowerCase().includes(term.trim().toLowerCase()))
  function select(href: string) {
    ref.current?.close()
    closeMenu()
    if (href === '/#new') document.getElementById('new')?.focus()
  }
  function show() { setTerm(''); setIndex(0); ref.current?.showModal() }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !e.isComposing) {
        e.preventDefault()
        if (ref.current?.open) ref.current.close()
        else show()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => {
    ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [index, term])
  return <>
    <button type="button" className="nav-item find" title="快捷查找" onClick={show}>
      <Search size={17}/><span>快捷查找</span><kbd>{saveKey} K</kbd>
    </button>
    <dialog className="help commands" ref={ref} aria-label="快捷查找" onClick={e => { if (e.target === ref.current) ref.current?.close() }}>
      <label><Search size={17}/>
        <input placeholder="查找项目或操作…" aria-label="搜索操作与项目" value={term} onKeyDown={e => {
          if (e.nativeEvent.isComposing || !actions.length) return
          if (e.key === 'Enter') {
            e.preventDefault()
            const href = actions[index]!.href
            select(href)
            location.assign(href)
          } else if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            setIndex((index + actions.length + (e.key === 'ArrowDown' ? 1 : -1)) % actions.length)
          }
        }} onChange={e => { setTerm(e.target.value); setIndex(0) }}/><kbd>Esc</kbd>
      </label>
      <div>{actions.map(({ name, icon: Icon, href }, i) =>
        <a key={href} href={href} onClick={() => select(href)} onMouseMove={() => setIndex(i)} aria-current={index === i || undefined}>
          <Icon size={16}/><span>{name}</span>{index === i && <CornerDownLeft size={15}/>}
        </a>)}
        {!actions.length && <p>没有匹配的项目或操作</p>}
      </div>
    </dialog>
  </>
}
