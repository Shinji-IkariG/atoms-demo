import { useState } from 'react'
import { Rethink } from './Rethink.tsx'
import { stamp } from './ui.ts'
import { ArrowUpRight, AppWindow, FileText, FolderOpen, Plus, Search, Star, X } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { api, explain, projectURL, remember } from './client.ts'

const formatter = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

function cardStatus(p: Project) {
  const plan = p.latestKind === 'plan'
  if (p.latestStatus === 'running') return plan ? '整理计划中' : '正在生成'
  if (p.latestStatus === 'failed') return '上次失败'
  if (p.latestStatus === 'stopped') return '上次已停止'
  if ((plan || p.latestNeedsInput) && p.latestStatus === 'complete' && p.latestBaseId === p.activeId) return '待确认计划'
  return p.activeId ? '' : '未构建草稿'
}

function excerpt({ title, prompt }: Project) {
  const [first, ...rest] = prompt.split('\n')
  return first?.trim() === title ? rest.join(' ').trim() : prompt
}

type Props = { favorites: boolean, setFavorites: (value: boolean) => void, projects: Project[], home: boolean, refresh: () => void, onChange: (project: Project) => void }
export function Library({ projects, home, favorites, setFavorites, onChange, refresh }: Props) {
  const [rethink, setRethink] = useState<Project>()
  const [query, updateQuery] = useState<string>(() => history.state?.query ?? '')
  function setQuery(value: string) {
    history.replaceState({ ...history.state, query: value }, '')
    updateQuery(value)
  }
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const normalized = query.trim().toLowerCase()
  const results = home ? projects.slice(0, 3) : projects.filter(p =>
    (!favorites || p.favorite) && [p.title, p.prompt].some(value => value.toLowerCase().includes(normalized)),
  )
  async function toggleFavorite(p: Project) {
    setPending(p.id)
    setError('')
    try {
      onChange(await api.update(p.id, { favorite: !p.favorite, revision: p.revision }))
    } catch (error) {
      setError(explain(error))
    } finally {
      setPending('')
    }
  }
  return <section className={home ? 'recents wrap' : 'library wrap'} aria-label={home ? '最近项目' : '项目列表'}>
    {!home && <>
      <div className="section-bar">
        <h1>项目</h1>
        <a className="primary" href="/#new"><Plus size={17}/>新建项目</a>
      </div>
      <div className="filters">
        <div className="switcher" role="group" aria-label="筛选项目">
          <button aria-pressed={!favorites} onClick={() => setFavorites(false)}>全部</button>
          <button aria-pressed={favorites} onClick={() => setFavorites(true)}>已收藏</button>
        </div>
        <div role="search" className="search">
          <Search size={16} />
          <input aria-label="搜索项目" placeholder="搜索项目或需求" value={query} onChange={e => setQuery(e.target.value)}/>
          {query && <button title="清除搜索" type="button" onClick={() => setQuery('')}><X size={15}/></button>}
        </div>
      </div>
    </>}
    {error && <p className="error" role="alert">{error} <button className="link" onClick={() => location.reload()}>刷新列表</button></p>}
    {results.length ? <ul className="grid">
      {results.map(p => <li className="card" key={p.id}>
        <a href={projectURL(p.id)} aria-label={'打开项目 ' + p.title}
          onClick={() => { if (!home) remember('library', { id: p.id, favorites, query }) }}>
          <span className={'stamp ' + stamp(p.id)}>{p.activeId ? <AppWindow size={20}/> : <FileText size={20}/>}</span>
          <h3>{p.title}</h3>
          <p>{excerpt(p)}</p>
          <span className="caption">
            <strong>{[p.activeNumber && '当前 v' + p.activeNumber, cardStatus(p)].filter(Boolean).join(' · ')}</strong>
            <time dateTime={new Date(p.updatedAt).toISOString()}>{formatter.format(p.updatedAt)}</time>
          </span>
          <ArrowUpRight size={16} className="go"/>
        </a>
        {p.activeId && <button type="button" className="link rethink-open" aria-haspopup="dialog"
          onClick={() => setRethink(p)}>按需求新建</button>}
        <button type="button" className="icon favorite" aria-pressed={p.favorite}
          title={p.favorite ? '取消收藏' : '收藏项目'} disabled={Boolean(pending)}
          onClick={() => toggleFavorite(p)}>
          <Star size={17} fill={p.favorite ? 'currentColor' : 'none'}/>
        </button>
      </li>)}
    </ul> : <div className="empty">
      {normalized ? <Search size={24}/> : favorites ? <Star size={24}/> : <FolderOpen size={25}/>}
      <div>
        <h3>{normalized ? '没有匹配的项目' : favorites ? '还没有收藏' : '还没有项目'}</h3>
        <p>{normalized ? '试试其他关键词，或清除搜索。' : favorites ? '点按项目上的星标，就能在这里找到它。' : '在上方输入需求，或先保存草稿。'}</p>
      </div>
      {normalized ? <button className="link" onClick={() => setQuery('')}>清除搜索</button>
        : favorites ? <button className="link" onClick={() => setFavorites(false)}>查看全部</button>
        : null}
    </div>}
    {rethink && <Rethink project={rethink} close={() => setRethink(undefined)} refresh={refresh}/>}
  </section>
}
