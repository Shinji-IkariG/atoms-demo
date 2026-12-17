import { GenerationContext } from './GenerationContext.ts'
import { useContext, useEffect, useRef, useState } from 'react'
import { CircleHelp, FolderClosed, ChevronRight, House, Menu, Palette, Star, Plus, Zap, CircleDot, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import type { Health } from './client.ts'
import { Command } from './Command.tsx'
import { Styles, themes } from './Styles.tsx'
import { AccessError, api, explain, healthName, projectURL, recall, reconcileComposer, remember } from './client.ts'
import { Composer } from './Composer.tsx'
import { Library } from './Library.tsx'
import { saveKey, stamp } from './ui.ts'

const page = location.pathname.replace(/\/$/, '') || '/'
const home = page === '/'
const detail = page.match(/^\/projects\/([a-f\d-]+)(?:\/preview)?$/i)?.[1]
const unknown = !home && page !== '/projects' && !detail

const libraryURL = (favorites: boolean) => favorites ? '/projects?favorites=1' : '/projects'
if (!detail) {
  const previous = recall<{ id: string, favorites: boolean, query: string } | null>('library', null)
  if (page === '/projects' && previous && location.hash === '#return-' + previous.id) {
    history.replaceState({ query: previous.query }, '', libraryURL(previous.favorites))
  }
  remember('library', null)
}

function useResource<T>(fetchResource: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [failure, setFailure] = useState<{ error:string, access?: AccessError }>({ error:'' })
  const [retrying, setRetrying] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    fetchResource().then(data => {
      if (active) { setData(data); setFailure({ error:'' }) }
    }).catch(error => {
      if (active) setFailure({ error:explain(error), access:error instanceof AccessError ? error : undefined })
    }).finally(() => { if (active) setRetrying(false) })
    return () => { active = false }
  }, [attempt])
  return { data, setData, ...failure, retrying, retry() { setRetrying(true); setAttempt(n => n+1) } }
}

function Brand() {
  return <a className="brand" aria-label="Atoms Demo 首页" href="/">
    <img width="30" height="30" src="/mark.svg" alt=""/>
    <span>Atoms</span><small>Demo</small>
  </a>
}

function examplesFor(health?: Health) {
  if (health?.provider === 'local') return 'local'
  if (health?.provider === 'disabled' && health.trials === true) return 'manual'
}

function Help({ samples }: { samples: ReturnType<typeof examplesFor> }) {
  const manual = samples === 'manual'
  const mode = useContext(GenerationContext)
  const ref = useRef<HTMLDialogElement>(null)
  return <>
    <button className="nav-item" title="使用帮助" onClick={() => ref.current?.showModal()}>
      <CircleHelp size={18}/><span>使用帮助</span>
    </button>
    <dialog className="help how-to" ref={ref} aria-label="使用帮助">
      <div className="section-bar">
        <h2>使用 Atoms Demo</h2>
        <button onClick={() => ref.current?.close()} className="icon" aria-label="关闭"><X size={18}/></button>
      </div>
      <p>先写下应用的目标，再补充使用人群、核心功能和喜欢的界面风格。也可以从 UTF-8 编码的 Markdown 或纯文本文档导入内容。</p>
      {manual ? <>
        <p>当前工作区未启用 AI 生成。「存为草稿」可以保存需求，示例应用可以手动操作。</p>
        <p>打开首页的体验卡，可以试用示例数据。点「需求与方案」把原需求填入首页，或点「保存为项目」保留体验中已保存的记录。</p>
      </> : <>
        <p>按 <kbd>Enter</kbd> 换行，按 <kbd>{saveKey}</kbd> + <kbd>Enter</kbd> 触发首页主按钮。「存为草稿」只保存需求，不调用 AI。</p>
        <p>首页默认选中「构建」。点「先看方案」可查看和修改方案，也可一键「批准并构建」。切换到「计划」后，点「生成计划」可逐项编辑、回答问题，确认后再构建。</p>
        <p>两种模式下都可以点「直接构建」跳过方案预览。需求清楚时直接生成应用，关键操作不明确时，AI 可能先提问。</p>
        <p>计划和追问都不会创建版本。只有成功保存代码才会创建新版本。恢复旧版只切换代码，应用数据不会回退。</p>
        <p>自动检查只覆盖报告中列出的离线步骤。请在预览中亲自试用关键功能，确认数据能保存。你可以点选界面元素描述修改，也可以直接改代码。</p>
        {mode === 'service' ? <>
          <p><strong>生成费用</strong>　拟定方案、构建和 AI 修改使用服务端配置的 API 密钥，费用按 API 提供方的规则计算。一次任务可能调用模型多次。</p>
          <p><strong>应用内 AI</strong>　成品当前无法实时调用 AI。可以要求改为手动填写，或用本地逻辑完成排序、计算等操作。</p>
        </> : mode === 'local' ? <>
          <p><strong>应用内 AI</strong>　你可以要求应用根据新输入生成文本，例如把笔记整理成摘要。排序、计算等可用本地逻辑完成。</p>
          <p>批准构建只授权生成应用。复杂任务可多轮设计、生成和复核。预览内每次 AI 起稿须另行核对并确认。各次调用均计入登录账户的个人用量。</p>
          <p>只读历史版本和离线导出的网页无法调用应用内 AI。</p>
        </> : <p>生成服务未就绪，请先确认服务状态和计费方式。</p>}
      </>}
      {samples && <p>点首页的「空白副本」，再选择应用，创建不含示例数据的可编辑副本。「说明书问答」仅在当前页面保留内容。</p>}
      <p>请勿输入密钥或隐私信息。项目保存在服务器上，通过此浏览器的 Cookie 找回。清除 Cookie、使用其他浏览器或 Cookie 过期后将无法访问旧项目。</p>
    </dialog>
  </>
}

function Sidebar({ projects, health, refresh, favorites }: { favorites: boolean, projects: Project[], health?: Health, refresh: () => void }) {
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
        <a className="nav-item new-project" title="新建项目" href="/#new" onClick={() => setMobileMenu(false)}><Plus size={18}/><span>新建项目</span></a>
        <Command projects={projects} closeMenu={() => setMobileMenu(false)}/>
        <a className="nav-item" title="首页" href="/" aria-current={home ? 'page' : undefined}>
          <House size={18}/><span>首页</span>
        </a>
        <a className="nav-item" title="项目" href="/projects" aria-current={!home && !favorites ? 'page' : undefined}>
          <FolderClosed size={18}/><span>项目</span>
        </a>
        <a href="/projects?favorites=1" className="nav-item" title="收藏" aria-current={!home && favorites ? 'page' : undefined}>
          <Star size={18}/><span>收藏</span>
        </a>
        <a className="nav-item" title="风格库" href="/?styles=all#styles" onClick={() => setMobileMenu(false)}>
          <Palette size={18}/><span>风格库</span>
        </a>
      </nav>
      {projects.length > 0 && <nav className="recent-nav" aria-label="最近更新的项目">
        <h2>最近</h2>
        {projects.slice(0, 5).map(p => <a className="nav-item" href={projectURL(p.id)} key={p.id}>
          <i className={'dot ' + stamp(p.id)}/><span>{p.title}</span>
        </a>)}
      </nav>}
      <div className="side-bottom">
        <Help samples={examplesFor(health)}/>
        <button type="button" className="workspace" title="重新检查生成服务" onClick={refresh}>
          <Zap size={17}/><span>{health?.provider === 'service' ? 'API' : 'Codex'} <small>· {healthName(health)}</small></span>
          <CircleDot size={13} className={health?.generation ? 'online' : ''}/>
        </button>
      </div>
    </div>
  </aside>
}

function Status({ error, retry, access, retrying }: { retrying?: boolean, error: string, retry: () => void, access?: AccessError }) {
  return error ? <div className="status" role="alert">
    <p>{error}</p>
    {access?.signIn && <a className="text-link" href={location.pathname} target="_blank" rel="noopener noreferrer">在新标签页验证</a>}
    <button className="link" disabled={retrying} onClick={retry}>重试</button>
    <a href="/projects" className="text-link">回到项目库</a>
  </div> : <div role="status" className="status">正在载入项目…</div>
}

function useConnection() {
  const [connection, setConnection] = useState<Health>()
  const [access, setAccess] = useState<AccessError>()
  const [offline, setOffline] = useState(!navigator.onLine)
  const [checking, setChecking] = useState(false)
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    let timer: number | undefined
    let current: Promise<Health> | undefined
    let invalidated = false
    let disconnected = !navigator.onLine
    function interrupt() {
      setConnection(previous => ({
        generation:false, availability:'offline',
        provider:previous?.provider ?? 'disabled', trials:previous?.trials,
      }))
    }
    async function check(manual = false) {
      if (current || (disconnected && !manual)) return
      invalidated = false
      clearTimeout(timer)
      setChecking(true)
      const request = api.health()
      current = request
      const result = await request.catch(error => error instanceof AccessError ? error : undefined)
      if (current !== request) return
      current = undefined
      setChecking(false)
      // Ignore a probe started before the last disconnect, even after a quick reconnect.
      if (invalidated) return checkVisible()
      if (result) {
        disconnected = false
        setOffline(false)
      }
      if (result instanceof AccessError) {
        setAccess(result)
        interrupt()
        return
      }
      if (!result && (disconnected || !navigator.onLine)) return disconnect()
      setAccess(undefined)
      if (result) setConnection(result)
      else interrupt()
      timer = window.setTimeout(checkVisible, result?.generation ? 30000 : 6000)
    }
    function checkVisible() {
      if (!document.hidden) check()
    }
    function disconnect() {
      disconnected = true
      clearTimeout(timer)
      invalidated = true
      setOffline(true)
      interrupt()
    }
    function reconnect() {
      disconnected = false
      setOffline(false)
      checkVisible()
    }
    refresh.current = () => check(true)
    if (disconnected) disconnect()
    else check()
    window.addEventListener('offline', disconnect)
    window.addEventListener('online', reconnect)
    document.addEventListener('visibilitychange', checkVisible)
    return () => {
      clearTimeout(timer)
      current = undefined
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('online', reconnect)
      document.removeEventListener('visibilitychange', checkVisible)
    }
  }, [])
  return { connection, access, offline, checking, retry:() => refresh.current() }
}

function Dashboard() {
  const state = useResource(api.list)
  const [favorites, setFavorites] = useState(() => new URLSearchParams(location.search).get('favorites') === '1')
  function filter(value: boolean) {
    history.replaceState(history.state, '', libraryURL(value))
    setFavorites(value)
  }
  const { connection, access, offline, checking, retry } = useConnection()
  const samples = examplesFor(connection)
  const projects = state.data ?? []
  const openStyles = location.search.includes('styles=all')
  const [tab, setTab] = useState<'styles' | 'recent'>()
  const [all, setAll] = useState(openStyles)
  const [themeId, setThemeId] = useState(() => recall<string>('theme', ''))
  const theme = themes.find(t => t.id === themeId)
  const styles = tab ? tab === 'styles' : openStyles || !projects.length
  useEffect(() => {
    document.title = (home ? '首页' : '项目') + ' · Atoms Demo'
  }, [])
  useEffect(() => {
    if (openStyles && state.data) document.getElementById('styles')?.scrollIntoView()
  }, [!!state.data])
  useEffect(() => {
    if (home && samples && state.data && location.hash === '#trial-heading') {
      document.getElementById('trial-heading')?.scrollIntoView({ block:'center' })
    }
  }, [samples, !!state.data])
  useEffect(() => {
    if ((home && styles) || !state.data?.some(p => p.latestStatus === 'running')) return
    let active = true
    let loading = false
    async function refresh() {
      if (document.hidden || loading) return
      loading = true
      try {
        const next = await api.list()
        if (active) state.setData(current => current === state.data ? next : current)
      } catch {
        // Keep the last snapshot and retry on the next tick.
      } finally {
        loading = false
      }
    }
    const timer = setInterval(refresh, 2500)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [state.data, styles])
  function pick(id: string) {
    remember('theme', id || null)
    setThemeId(id)
    document.getElementById('new')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  function update(project: Project) {
    state.setData(current => {
      const previous = current?.find(p => p.id === project.id)
      if (!current || !previous || previous.revision > project.revision) return current
      return [{ ...previous, ...project }, ...current.filter(p => p.id !== project.id)]
    })
  }
  return <GenerationContext.Provider value={connection?.provider === 'disabled' ? 'unknown' : connection?.provider ?? 'unknown'}>
    <div className="app">
    <Sidebar favorites={favorites} projects={projects} health={connection} refresh={retry}/>
    <main className="dashboard">
      {home && <Composer theme={theme} remove={() => pick('')} ready={Boolean(state.data) && !access}
        samples={samples} connection={connection} offline={offline} checking={checking} retry={retry}/>}
      {home && connection?.provider === 'service' && <p className="wrap">生成使用服务端配置的 API 密钥，按提供方规则计费。成品当前无法调用应用内 AI。</p>}
      {state.data && access && <Status retrying={checking} access={access} error={access.message} retry={retry}/>}
      {state.data ? <>
        {home && <div className="shelf wrap" id="styles">
          <div className="section-bar">
            <div className="shelf-nav" role="group" aria-label="工作区内容">
              <button aria-pressed={styles} onClick={() => setTab('styles')}>风格灵感</button>
              <button aria-pressed={!styles} onClick={() => setTab('recent')}>最近项目</button>
            </div>
            {styles ? <button className="text-link" onClick={() => setAll(!all)}>{all ? '收起' : '全部风格'}<ChevronRight size={15}/></button>
              : <a href="/projects" className="text-link">查看全部 <ChevronRight size={15}/></a>}
          </div>
          {styles && <Styles choose={t => pick(t.id)} selected={themeId} all={all}/>}
        </div>}
        {(!home || !styles) && <Library manual={connection && samples === 'manual'} favorites={favorites} setFavorites={filter} projects={projects} home={home} onChange={update} refresh={state.retry}/>}
      </> : <Status {...state} retrying={state.retrying || checking} retry={() => { state.retry(); retry() }}/>}
    </main>
    </div>
  </GenerationContext.Provider>
}

function Detail({ id }: { id: string }) {
  const editor = useResource(() => import('./Editor.tsx'))
  const state = useResource(() => api.workspace(id).then(reconcileComposer))
  // Reload the entry on chunk failure so a new deployment can supply updated URLs.
  if (editor.error) return <Status error="编辑器加载失败，请刷新页面重试。" retry={() => location.reload()}/>
  const Editor = editor.data?.Editor
  return state.data && Editor ? <Editor initial={state.data} standalone={page.endsWith('/preview')}/> : <Status {...state}/>
}

export function App() {
  if (unknown) return <Status error="未找到此页面。" retry={() => location.reload()}/>
  return detail ? <Detail id={detail}/> : <Dashboard/>
}
