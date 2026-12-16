import { useLayoutEffect, useRef, useState } from 'react'
import './versions-context.css'
import { VersionChanges } from './VersionChanges.tsx'
import { Check, CopyPlus, History, LoaderCircle, X } from 'lucide-react'
import type { ForkProject, Project, VersionInfo, Workspace } from '../../shared/contracts.ts'
import { MAX_TITLE } from '../../shared/limits.ts'
import { api, explain, projectURL, ProjectError, recall, remember } from './client.ts'

const clock = new Intl.DateTimeFormat('zh-CN', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false })
type Props = {
  workspace: Workspace, versionId?: string, blocked: string,
  view: (version: VersionInfo) => void, close: () => void
}
function copyTitle(title:string, number:number) {
  const suffix = ' · v' + number + ' 副本'
  let name = title
  while (name.length + suffix.length > MAX_TITLE) name = Array.from(name).slice(0,-1).join('')
  return name + suffix
}

function Copy({ workspace, version, blocked, back, lock }: Pick<Props,'workspace' | 'blocked'> & {
  version: VersionInfo, back: () => void, lock: (value:boolean) => void
}) {
  const { project, data } = workspace
  const key = 'fork-' + project.id + '-' + version.id
  const [retry, setRetry] = useState(() => recall<ForkProject | null>(key, null))
  const [title, setTitle] = useState(retry?.title ?? copyTitle(project.title, version.number))
  const [withData, setWithData] = useState(retry ? retry.dataRevision !== null : false)
  const [created, setCreated] = useState<Project>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  async function submit() {
    if (blocked || busy.current || !title.trim() || created) return
    const input = retry ?? { id:crypto.randomUUID(), title:title.trim(), revision:project.revision,
      dataRevision:withData ? data.revision : null }
    busy.current = true
    setPending(true)
    setError('')
    lock(true)
    try {
      if (!retry && !remember(key, input)) throw new Error('storage')
      setCreated(await api.fork(project.id, version.id, input))
      remember(key, null)
    } catch (e) {
      if (e instanceof ProjectError) {
        remember(key, null)
        setRetry(null)
        setError(explain(e))
      } else if (e instanceof Error && e.message === 'storage') {
        setError('无法保留本次请求，请允许浏览器暂存后再创建。')
      } else {
        setRetry(input)
        setError('还没收到创建结果，重试会沿用同一个请求。')
      }
    } finally {
      setPending(false)
      busy.current = false
      lock(false)
    }
  }
  return created ? <div className="copy-created">
    <p role="status">已创建「{created.title}」。原项目和副本可以分别修改。</p>
    <div className="editor-bar">
      <button className="tool" onClick={back}>返回历史</button>
      <a className="primary" target="_blank" rel="noopener noreferrer" href={projectURL(created.id)}>打开副本</a>
    </div>
  </div> : <form className="copy-form" onSubmit={e => { e.preventDefault(); void submit() }}>
    <p>保留项目需求和 v{version.number} 的代码，从新项目的 v1 开始。原项目不会切换版本，也不会调用 AI。</p>
    <label>新项目名称<input type="text" maxLength={MAX_TITLE} disabled={pending || !!retry} value={title}
      onChange={e => setTitle(e.target.value)} /></label>
    <label className="data-option"><input type="checkbox" checked={withData} disabled={pending || !!retry}
      onChange={e => setWithData(e.target.checked)}/>复制当前已保存的应用数据</label>
    <small>{withData ? '使用项目最新保存的数据。旧版代码可能无法识别新字段。' : '默认不带数据。历史预览中的试用记录不会复制。'}</small>
    {retry && !error && <p>上次创建结果尚未确认，可安全重试原请求。</p>}
    {(blocked || error) && <p role="alert">{blocked || error}</p>}
    <div className="editor-bar">
      <button type="button" className="tool" disabled={pending} onClick={back}>取消</button>
      <button type="submit" className="primary" disabled={!!blocked || pending || !title.trim()}>
        {pending && <LoaderCircle size={15} className="spin"/>}{retry ? '重试创建' : '创建副本'}
      </button>
    </div>
  </form>
}

export function Versions({ workspace, versionId, blocked, view, close }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [source, setSource] = useState<VersionInfo>()
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const { active, versions } = workspace
  // Editor also blocks copying during generation, when previews remain available.
  const switchBlocked = !!blocked && !workspace.jobs.some(job => job.status === 'running')
  const viewingPast = active && versionId && versionId !== active.id
  const matches = versions.filter(v => !term || String(v.number) === term.replace(/^(v|版本)\s*/, '') ||
    v.notes.toLowerCase().includes(term))
  const [locked, lock] = useState(false)
  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={modal} className="help history-dialog" aria-label="查看历史版本"
    onCancel={e => { e.preventDefault(); if (!locked) close() }}>
    <div className="section-bar">
      <h2>{source ? <><CopyPlus size={17}/>从 v{source.number} 新建项目</> : <><History size={17}/>版本历史</>}</h2>
      <button className="icon" title="关闭版本历史" disabled={locked} onClick={close}><X size={17}/></button>
    </div>
    {source ? <Copy workspace={workspace} version={source} back={() => setSource(undefined)} lock={lock} blocked={blocked}/> :
      <>
        {blocked && <p className="copy-blocked" role="status">
          {blocked}{switchBlocked && '完成后可切换版本。'}
        </p>}
        {versions.length > 1 && <div className="recovery-context">
          <p>点选版本先预览，也可以与当前版对比。恢复只切换页面代码，对话会保留。各版共用的应用数据不会回退或清空。</p>
          <div>
            <input type="search" aria-label="查找版本" placeholder="输入版本号或说明关键词"
              value={query} onChange={e => setQuery(e.target.value)}/>
            {viewingPast && <button className="link" disabled={switchBlocked} onClick={() => view(active)}>返回当前 v{active.number}</button>}
          </div>
          {!matches.length && <p role="status">未找到匹配版本。<button className="link" onClick={() => setQuery('')}>显示全部</button></p>}
        </div>}
        <ul>{matches.map(v => <li key={v.id}>
          <button className="history-entry" disabled={switchBlocked} onClick={() => view(v)} aria-current={v.id === versionId || undefined}
            onKeyDown={event => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              event.preventDefault()
              const row = event.currentTarget.parentElement!
              const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling
              next?.querySelector<HTMLButtonElement>('.history-entry')?.focus()
            }}>
            <span><b>版本 {v.number}</b>{v.id === workspace.active?.id && <small><Check size={13}/>当前</small>}
              {v.id !== active?.id && <small>{v.id === versionId ? '回看中' : '预览'}</small>}
              <time>{clock.format(v.createdAt)}</time></span>
            <span>{v.notes}</span>
          </button>
          <button className="tool copy-open" disabled={!!blocked} aria-label={'从 v' + v.number + ' 新建项目'}
            onClick={() => setSource(v)}><CopyPlus size={14}/>新建副本</button>
          {workspace.active && workspace.active.id !== v.id &&
            <VersionChanges key={workspace.active.id} workspace={workspace} active={workspace.active} selected={v}/>}
        </li>)}</ul>
      </>}
  </dialog>
}
