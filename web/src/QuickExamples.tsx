import { useRef, useState } from 'react'
import { BookOpen, ChevronRight, ClipboardList, Coffee, LayoutGrid, PenLine, X } from 'lucide-react'
import { api, explain, projectURL, recall, remember } from './client.ts'
import './quick-examples.css'

const examples = [
  { key:'drafts', title:'社区活动文案台', icon:PenLine, description:'填入活动材料，任选两种语气之一生成百字以内的招募文案，编辑后保存。' },
  { key:'explain', title:'说明书问答', icon:BookOpen, description:'粘贴说明书原文并提问。回答附上原文，找不到答案时会明确说明。' },
  { key:'cups', title:'陶杯验收簿', icon:Coffee, description:'AI 提取杯号和容量，手动修正后在本地判定是否合格。勾选已核对后才能保存。' },
  { key:'index', title:'发稿清单', icon:ClipboardList, description:'按日期排序、按标题搜索。全程使用本地逻辑，无需模型，不消耗 AI 用量。' },
] as const
type Key = typeof examples[number]['key']

export function QuickExamples() {
  const dialog = useRef<HTMLDialogElement>(null)
  const ids = useRef<Partial<Record<Key, string>>>({})
  const [pending, setPending] = useState<Key>()
  const [error, setError] = useState('')

  async function open(key: Key) {
    if (pending) return
    setPending(key)
    setError('')
    const storageKey = 'example-' + key
    try {
      const id = ids.current[key] ??= recall<string>(storageKey, '') || crypto.randomUUID()
      remember(storageKey, id)
      const project = await api.fromExample(id, key)
      if (project.id !== id) throw Error('Unexpected project')
      remember(storageKey, null)
      location.assign(projectURL(project.id))
    } catch (err) {
      setError(explain(err))
      setPending(undefined)
    }
  }

  return <div className="quick-examples">
    <button className="text-link" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <LayoutGrid size={15}/>试用已生成应用<ChevronRight size={15}/>
    </button>
    <dialog ref={dialog} aria-label="试用已生成应用" onCancel={e => { if (pending) e.preventDefault() }}>
      <div className="section-bar">
        <h2>试用已生成应用</h2>
        <button className="icon" disabled={!!pending} aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      <p>选择应用后会创建你的可编辑副本，不消耗构建次数或 AI 用量。副本不含原有数据、登录信息或历史记录。每次调用 AI 都需你确认。</p>
      {examples.map(({ key, title, description, icon: Icon }) =>
        <button key={key} className="quick-choice" disabled={!!pending} onClick={() => open(key)}>
          <Icon size={20}/>
          <span><strong>{title}</strong>{description}</span>
          <ChevronRight size={16}/>
        </button>)}
      {pending && <p role="status">正在打开副本…</p>}
      {error && <p className="error" role="alert">{error} 可再次选择同一应用重试。</p>}
    </dialog>
  </div>
}
