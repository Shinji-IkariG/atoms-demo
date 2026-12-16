import { useMemo, useState } from 'react'
import { Rethink } from './Rethink.tsx'
import {
  AppWindow, ArrowRight, ArrowUpRight, CircleAlert, CirclePause, FilePenLine,
  FilePlus2, FolderOpen, ListChecks, LoaderCircle, Plus, Search, Star, X,
} from 'lucide-react'
import type { Project } from '../../shared/contracts.ts'
import { api, explain, projectURL, remember } from './client.ts'
import './library-actions.css'

const formatter = new Intl.DateTimeFormat('zh-CN', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false })

// The newest attempt and the available version are independent. A failed edit
// can still leave a working preview, and restoring an older version supersedes a plan.
function entry(p: Project, manual: boolean) {
  const plan = p.latestKind === 'plan'
  const edit = manual ? '手动编辑' : '继续创作'
  if (p.latestStatus === 'running') return {
    tone:'busy', icon:LoaderCircle, status:plan ? '整理计划中' : '正在生成', action:'查看进度',
  }
  if (p.latestStatus === 'failed' || p.latestStatus === 'stopped') {
    const failed = p.latestStatus === 'failed'
    return { tone:failed ? 'failed' : 'stopped', icon:failed ? CircleAlert : CirclePause,
      status:failed ? '上次失败' : '上次已停止', action:p.activeId ? edit : '查看详情' }
  }
  if ((plan || p.latestNeedsInput) && p.latestStatus === 'complete' && p.latestBaseId === p.activeId) {
    return { tone:'review', icon:ListChecks, status:manual ? '已有方案' : '待确认计划', action:'查看方案' }
  }
  return p.activeId
    ? { tone:'ready', icon:AppWindow, status:'可预览', action:edit }
    : { tone:'draft', icon:FilePenLine, status:'未构建草稿', action:'编辑草稿' }
}

function excerpt({ title, prompt }: Project) {
  const text = prompt.trim()
  if (text === title) return ''
  if (text.startsWith(title) && /^[ \t]*[\r\n。！？!?]/.test(text.slice(title.length))) {
    return text.slice(title.length).replace(/^[\s。！？!?]+/, '')
  }
  return text
}

// Number the full collection so filtering and recent edits keep the same labels.
function duplicateNumbers(projects: Project[]) {
  const groups = new Map<string, Project[]>()
  for (const project of projects) {
    const group = groups.get(project.title)
    if (group) group.push(project)
    else groups.set(project.title, [project])
  }
  const numbers = new Map<string, number>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    group.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    group.forEach((project, index) => numbers.set(project.id, index + 1))
  }
  return numbers
}

type Props = { manual:boolean | undefined, favorites: boolean, setFavorites: (value: boolean) => void, projects: Project[], home: boolean, refresh: () => void, onChange: (project: Project) => void }
export function Library({ manual, projects, home, favorites, setFavorites, onChange, refresh }: Props) {
  const [rethink, setRethink] = useState<Project>()
  const [query, updateQuery] = useState<string>(() => history.state?.query ?? '')
  function setQuery(value: string) {
    history.replaceState({ ...history.state, query: value }, '')
    updateQuery(value)
  }
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const numbers = useMemo(() => duplicateNumbers(projects), [projects])
  const normalized = home ? '' : query.trim().toLowerCase()
  const matches = normalized ? projects.filter(p =>
    [p.title, p.prompt].some(value => value.toLowerCase().includes(normalized)),
  ) : projects
  const saved = home ? [] : matches.filter(p => p.favorite)
  const results = home ? projects.slice(0, 3) : favorites ? saved : matches
  const otherMatches = favorites && !!matches.length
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
  return <section className={'project-collection wrap ' + (home ? 'recents' : 'library')} aria-label={home ? '最近项目' : '项目列表'}>
    {!home && <>
      <div className="section-bar">
        <h1>项目</h1>
        <a className="primary" href="/#new"><Plus size={17}/>新建项目</a>
      </div>
      <div className="filters">
        <div className="switcher" role="group" aria-label="筛选项目">
          <button aria-pressed={!favorites} onClick={() => setFavorites(false)}>全部<span aria-hidden="true">{matches.length}</span></button>
          <button aria-pressed={favorites} onClick={() => setFavorites(true)}>已收藏<span aria-hidden="true">{saved.length}</span></button>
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
      {results.map(p => {
        const { tone, icon:Icon, status, action } = entry(p, !!manual)
        const version = p.activeId && p.activeNumber ? '当前 v' + p.activeNumber : ''
        const number = numbers.get(p.id)
        const label = number ? p.title + ' #' + number : p.title
        const summary = excerpt(p)
        const url = projectURL(p.id)
        return <li className="card" data-tone={tone} key={p.id}>
          <a href={url} className="project-main" aria-label={'打开项目 ' + label + '，' + action}
            onClick={() => { if (!home) remember('library', { id:p.id, favorites, query }) }}>
            <div className="project-heading">
              <span className="project-symbol"><Icon size={19} aria-hidden="true"/></span>
              <h3 title={label}>{p.title}</h3>
              {number && <span className="project-number">#{number}</span>}
            </div>
            {summary && <p>{summary}</p>}
            <span className="caption">
              <strong>{[version,status].filter(Boolean).join(' · ')}</strong>
              <time dateTime={new Date(p.updatedAt).toISOString()} title={'更新于 ' + formatter.format(p.updatedAt)}>
                {formatter.format(p.updatedAt)}
              </time>
            </span>
            <span className="project-action">{action}<ArrowRight size={14} aria-hidden="true"/></span>
          </a>
          {p.activeId && <div className="project-tools">
            <a className="project-preview" href={url + '/preview'} target="_blank" rel="noopener noreferrer"
              aria-label={'预览应用 ' + label} title="在新标签页预览当前版本">
              预览<ArrowUpRight size={15} aria-hidden="true"/>
            </a>
            <button type="button" className="rethink-open" aria-haspopup="dialog" disabled={manual === undefined}
              title="用已保存的需求新建项目，不带入旧代码和数据" onClick={() => setRethink(p)}>
              <FilePlus2 size={15} aria-hidden="true"/>按需求新建
            </button>
          </div>}
          <button type="button" className="icon favorite" aria-pressed={p.favorite} aria-busy={pending === p.id}
            title={p.favorite ? '取消收藏' : '收藏项目'} disabled={Boolean(pending)}
            onClick={() => toggleFavorite(p)}>
            {pending === p.id ? <LoaderCircle size={16} className="spin"/> :
              <Star size={18} fill={p.favorite ? 'currentColor' : 'none'}/>}
          </button>
        </li>
      })}
    </ul> : <div className="empty">
      {normalized ? <Search size={24}/> : favorites ? <Star size={24}/> : <FolderOpen size={25}/>}
      <div>
        <h3>{normalized ? '没有匹配的项目' : favorites ? '还没有收藏' : '还没有项目'}</h3>
        <p>{normalized ? otherMatches ? '匹配的项目尚未收藏。' : '试试其他关键词，或清除搜索。'
          : favorites ? '点按项目上的星标，就能在这里找到它。' :
            home ? '在上方输入需求，或先保存草稿。' : '点「新建项目」输入需求，也可以先保存草稿。'}</p>
      </div>
      {normalized && !otherMatches ? <button className="link" onClick={() => setQuery('')}>清除搜索</button>
        : favorites && <button className="link" onClick={() => setFavorites(false)}>查看全部</button>}
    </div>}
    {rethink && <Rethink manual={!!manual} project={rethink} close={() => setRethink(undefined)} refresh={refresh}/>}
  </section>
}
