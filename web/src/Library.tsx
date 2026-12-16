import { useState } from 'react'
import { stamp } from './ui.ts'
import { ArrowUpRight, ChevronRight, FileText, FolderOpen, Plus, Search, Star, X } from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { api, explain, projectURL } from './client.ts'

const formatter = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })

function excerpt({ title, prompt }: Project) {
  const [first, ...rest] = prompt.split('\n')
  return first?.trim() === title ? rest.join(' ').trim() : prompt
}

type Props = { projects: Project[], home: boolean, onChange: (project: Project) => void }
export function Library({ projects, home, onChange }: Props) {
  const [favorites, setFavorites] = useState(false)
  const [query, setQuery] = useState('')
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
    {home ? <div className="section-bar">
      <h2>最近项目</h2>
      <a href="/projects" className="text-link">查看全部 <ChevronRight size={15}/></a>
    </div> : <>
      <div className="section-bar">
        <h1>项目</h1>
        <a className="primary" href="/#new"><Plus size={17}/>新建草稿</a>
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
        <a href={projectURL(p.id)} aria-label={'打开项目 ' + p.title}>
          <span className={'stamp ' + stamp(p.id)}><FileText size={20}/></span>
          <h3>{p.title}</h3>
          <p>{excerpt(p)}</p>
          <span className="caption">草稿 <span>·</span> <time dateTime={new Date(p.updatedAt).toISOString()}>{formatter.format(p.updatedAt)}</time></span>
          <ArrowUpRight size={16} className="go"/>
        </a>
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
        <p>{normalized ? '试试其他关键词，或清除搜索。' : favorites ? '点按项目上的星标，就能在这里找到它。' : '保存后的草稿会出现在这里。'}</p>
      </div>
      {normalized ? <button className="link" onClick={() => setQuery('')}>清除搜索</button>
        : favorites ? <button className="link" onClick={() => setFavorites(false)}>查看全部</button>
        : null}
    </div>}
  </section>
}
