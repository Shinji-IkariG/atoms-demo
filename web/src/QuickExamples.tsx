import { useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, CalendarRange, Wrench, ChevronRight, ClipboardList, Coffee, LayoutGrid, PenLine, X } from 'lucide-react'
import { api, explain, projectURL, recall, remember } from './client.ts'
import { Trial } from './Trial.tsx'
import './quick-examples.css'

const trials = [
  {key:'editorial',title:'品牌 GEO 工作台',detail:'选题、创作与营销排期'},
  {key:'repair',title:'社区维修站',detail:'派单、返修与验收'},
  {key:'cups',title:'陶杯验收簿',detail:'记录容量，核对判定结果'},
] as const

const examples = [
  { key:'editorial', title:'品牌GEO创作工作台', icon:CalendarRange, description:'建品牌和选题，起草文章、图文或脚本。审定后加入日历，手动记录执行结果与回答中的品牌提及。' },
  { key:'repair', title:'社区维修站', icon:Wrench, description:'登记故障、派单给师傅、提交处理结果，验收不通过可以退回返修。无需模型。' },
  { key:'drafts', title:'社区活动文案台', icon:PenLine, description:'让 AI 根据资料起草百字招募文案，也可以手写、编辑和保存。' },
  { key:'explain', title:'说明书问答', icon:BookOpen, description:'贴入资料向 AI 提问。回答引用原文，找不到依据时会说明。' },
  { key:'cups', title:'陶杯验收簿', icon:Coffee, description:'AI 提取杯号和容量，手动修正后在本地判定是否合格。勾选已核对后才能保存。' },
  { key:'index', title:'发稿清单', icon:ClipboardList, description:'按日期排序、按标题搜索。全程使用本地逻辑，无需模型，不消耗 AI 用量。' },
] as const
type Key = typeof examples[number]['key']

const manualDescriptions: Partial<Record<Key, string>> = {
  editorial:'建品牌和选题，手写文章、图文或脚本，审核后加入日历并记录执行结果。',
  drafts:'手写标题和百字以内的招募文案，保存到草稿箱，随时打开修改。',
  explain:'对照说明书手写回答草稿。智能问答关闭，内容仅保留在当前页面。',
  cups:'手填杯号和容量，自动判定是否合格。逐杯核对后保存。',
}

type Props = {manual:boolean, disabled:boolean, draft:string, append:(text:string)=>void}
export function QuickExamples({manual,disabled,draft,append}:Props) {
  const [active,setActive] = useState<typeof trials[number]>()
  const dialog = useRef<HTMLDialogElement>(null)
  const [ids,setIds] = useState<Partial<Record<Key,string>>>(() => {
    const cached:Partial<Record<Key,string>>={}
    for (const {key} of examples) {
      const id=recall<unknown>('example-'+key,null)
      if (typeof id==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)) cached[key]=id
    }
    return cached
  })
  const [pending, setPending] = useState<Key>()
  const [error, setError] = useState('')

  async function open(key: Key, previous?:string) {
    if (pending) return
    setPending(key)
    setError('')
    const storageKey = 'example-' + key
    try {
      const id = previous ?? crypto.randomUUID()
      setIds({...ids,[key]:id})
      remember(storageKey, id)
      const existing = previous && (await api.list()).find(project=>project.id===id)
      const project = existing || await api.fromExample(id, key)
      if (project.id !== id) throw Error('Unexpected project')
      remember(storageKey, null)
      location.assign(projectURL(project.id))
    } catch (err) {
      setError(explain(err))
      setPending(undefined)
    }
  }

  return <section className="quick-examples wrap" inert={disabled} aria-labelledby="trial-heading">
    <div className="section-bar">
      <h2 id="trial-heading">体验应用</h2>
      <span id="trial-summary">{manual ? `${trials.length} 个含示例数据` : '示例数据 · 无需创建项目'}</span>
      <button className="text-link" aria-label="试用已生成应用" aria-describedby={manual ? 'blank-entry' : undefined} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <LayoutGrid size={15}/>{manual ? <span id="blank-entry">空白副本（{examples.length}）</span> : '全部示例'}<ChevronRight size={15}/>
      </button>
    </div>
    <div className="trial-cards">
      {trials.map(item=><button key={item.key} className={'trial-card '+item.key}
        aria-label={'体验'+item.title} aria-describedby={manual ? 'trial-summary' : undefined} aria-haspopup="dialog" onClick={()=>setActive(item)}>
        <img src={'/example-'+item.key+'.svg'} width="136" height="128" alt=""/>
        <span><strong>{item.title}</strong><small>{item.detail}</small></span>
        <b>打开体验<ArrowUpRight size={14}/></b>
      </button>)}
    </div>
    {active && <Trial manual={manual} draft={draft} append={append} example={active.key} title={active.title} exit={()=>setActive(undefined)}/>}
    <dialog className="example-picker" ref={dialog} aria-label="试用已生成应用" onCancel={e => { if (pending) e.preventDefault() }}>
      <div className="section-bar">
        <h2>从空白副本开始</h2>
        <button className="icon" disabled={!!pending} aria-label="关闭" onClick={() => dialog.current?.close()}><X size={18}/></button>
      </div>
      <p>新建的副本可编辑，不含示例数据和原项目记录。{manual ?
        '可手动操作，AI 生成和应用内 AI 均未启用。' : '创建不消耗构建次数，每次调用 AI 都需你确认。'}</p>
      <div className="example-grid">
      {examples.map(({ key, title, description, icon: Icon }) =>
        <div key={key}>
          <button className="quick-choice" disabled={!!pending} onClick={() => open(key,ids[key])}>
            <Icon size={20}/>
            <span><strong>{title}</strong>{ids[key] ? '重试上次请求，已有副本会直接打开，可能包含后续编辑。未找到时将创建副本。' : manual ? manualDescriptions[key] ?? description : description}</span>
            <ChevronRight size={16}/>
          </button>
          {ids[key] && <button className="tool" aria-description={title} disabled={!!pending} onClick={()=>open(key)}>另建空白副本</button>}
        </div>)}
      </div>
      {pending && <p role="status">正在打开副本…</p>}
      {error && <p className="error" role="alert">{error} 可再次选择同一应用重试。</p>}
    </dialog>
  </section>
}
