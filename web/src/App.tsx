import { useEffect, useRef, useState } from 'react'
import { CircleHelp, FolderClosed, HardDrive, House, Menu, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { api, explain, projectURL } from './client.ts'
import { Composer } from './Composer.tsx'
import { Library } from './Library.tsx'
import { Editor } from './Editor.tsx'
import { saveKey, stamp } from './ui.ts'

const page = location.pathname.replace(/\/$/, '') || '/'
const home = page === '/'
const detail = page.match(/^\/projects\/([a-f\d-]+)$/i)?.[1]
const unknown = !home && page !== '/projects' && !detail

function useResource<T>(fetchResource: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    fetchResource().then(data => {
      if (active) setData(data)
    }).catch(error => {
      if (active) setError(explain(error))
    })
    return () => { active = false }
  }, [attempt])
  return { data, setData, error, retry() { setError(''); setAttempt(attempt + 1) } }
}

function Brand() {
  return <a className="brand" aria-label="Atoms Demo 首页" href="/">
    <img width="30" height="30" src="/mark.svg" alt=""/>
    <span>Atoms</span><small>Demo</small>
  </a>
}

function Help() {
  const ref = useRef<HTMLDialogElement>(null)
  return <>
    <button className="nav-item" title="使用帮助" onClick={() => ref.current?.showModal()}>
      <CircleHelp size={18}/><span>使用帮助</span>
    </button>
    <dialog className="help" ref={ref} aria-label="使用帮助">
      <div className="section-bar">
        <h2>草稿工作区</h2>
        <button onClick={() => ref.current?.close()} className="icon" aria-label="关闭"><X size={18}/></button>
      </div>
      <p>先写下应用的目标，再补充使用人群、核心功能和喜欢的界面风格。也可以从 UTF-8 编码的 Markdown 或纯文本文档导入内容。</p>
      <p>按 <kbd>Enter</kbd> 换行，按 <kbd>{saveKey}</kbd> + <kbd>Enter</kbd> 创建或保存草稿。当前版本不会调用 AI，也不会发布内容。</p>
      <p>草稿保存在工作区服务器上，通过此浏览器的 Cookie 找回。清除 Cookie、使用其他浏览器或 Cookie 过期后将无法访问旧项目。</p>
    </dialog>
  </>
}

function Sidebar({ projects }: { projects: Project[] }) {
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sidebar') === 'closed' } catch { return false }
  })
  const [mobileMenu, setMobileMenu] = useState(false)
  function toggle() {
    try { localStorage.setItem('sidebar', collapsed ? 'open' : 'closed') } catch { /* Optional preference. */ }
    setCollapsed(!collapsed)
  }
  return <aside className={'sidebar' + (collapsed ? ' narrow' : '') + (mobileMenu ? ' mobile-open' : '')}
    onKeyDown={e => { if (e.key === 'Escape') setMobileMenu(false) }}>
    <div className="side-top">
      <Brand/>
      <button className="icon collapse" onClick={toggle} aria-expanded={!collapsed} title={collapsed ? '展开侧栏' : '收起侧栏'}>
        {collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
      </button>
      <a className="mobile-library text-link" href="/projects"><FolderClosed size={17}/>项目</a>
      <button className="icon menu" onClick={() => setMobileMenu(!mobileMenu)} title={mobileMenu ? '关闭菜单' : '打开菜单'} aria-expanded={mobileMenu}>
        {mobileMenu ? <X size={20}/> : <Menu size={20}/>}
      </button>
    </div>
    <div className="nav-body">
      <nav aria-label="工作区">
        <a className="nav-item" title="首页" href="/" aria-current={home ? 'page' : undefined}>
          <House size={18}/><span>首页</span>
        </a>
        <a className="nav-item" title="项目" href="/projects" aria-current={!home ? 'page' : undefined}>
          <FolderClosed size={18}/><span>项目</span>
        </a>
      </nav>
      {projects.length > 0 && <nav className="recent-nav" aria-label="最近更新的项目">
        <h2>最近</h2>
        {projects.slice(0, 5).map(p => <a className="nav-item" href={projectURL(p.id)} key={p.id}>
          <i className={'dot ' + stamp(p.id)}/><span>{p.title}</span>
        </a>)}
      </nav>}
      <div className="side-bottom">
        <Help/>
        <div className="workspace" title="本地工作区">
          <HardDrive size={18}/><span>本地工作区</span>
        </div>
      </div>
    </div>
  </aside>
}

function Status({ error, retry }: { error: string, retry: () => void }) {
  return error ? <div className="status" role="alert">
    <p>{error}</p>
    <button className="link" onClick={retry}>重试</button>
    <a href="/projects" className="text-link">回到项目库</a>
  </div> : <div role="status" className="status">正在载入项目…</div>
}

function Dashboard() {
  const state = useResource(api.list)
  const projects = state.data ?? []
  useEffect(() => { document.title = (home ? '首页' : '项目') + ' · Atoms Demo' }, [])
  function update(project: Project) {
    state.setData([project, ...projects.filter(p => p.id !== project.id)])
  }
  return <div className="app">
    <Sidebar projects={projects}/>
    <main className="dashboard">
      {home && <Composer ready={Boolean(state.data)}/>}
      {state.data ? <Library projects={projects} home={home} onChange={update}/> : <Status {...state}/>}
    </main>
  </div>
}

function Detail({ id }: { id: string }) {
  const state = useResource(() => api.get(id))
  return state.data ? <Editor project={state.data}/> : <Status {...state}/>
}

export function App() {
  if (unknown) return <Status error="未找到此页面。" retry={() => location.reload()}/>
  return detail ? <Detail id={detail}/> : <Dashboard/>
}
