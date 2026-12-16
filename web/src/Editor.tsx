import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import {
  ArrowLeft, ArrowUpRight, Check, ChevronDown, CircleAlert, CodeXml, Database, Download,
  Expand, FilePenLine, History, ListChecks, LoaderCircle, MessageSquare, Minimize, Monitor, MousePointer2,
  PanelLeftClose, PanelLeftOpen, RefreshCw, RotateCcw, Smartphone, Star, X,
} from 'lucide-react'
import type { VersionInfo, Workspace } from '../../shared/contracts.ts'
import { api, projectURL, recall, remember } from './client.ts'
import { Brief } from './Brief.tsx'
import { Chat, stageLabel } from './Chat.tsx'
import { Preview } from './Preview.tsx'
import type { Selection } from './Preview.tsx'
import { exportData, exportPage } from './export.ts'
import { CheckNotice, CheckPanel, reportLabel } from './CheckPanel.tsx'
import { useChecks } from './useChecks.ts'
import { useWorkspace } from './useWorkspace.ts'

const Code = lazy(() => import('./Code.tsx'))
const clock = new Intl.DateTimeFormat('zh-CN', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false })
const tabs = [
  { id:'preview', name:'预览', icon:Monitor },
  { id:'code', name:'代码', icon:CodeXml },
  { id:'data', name:'数据', icon:Database },
  { id:'checks', name:'检查', icon:ListChecks },
] as const
type Props = { initial: Workspace, standalone: boolean }

export function Editor({ initial, standalone }: Props) {
  const [mobilePreview, setMobilePreview] = useState(standalone || (!!initial.active && initial.jobs.at(-1)?.status === 'complete' && initial.jobs.at(-1)?.kind !== 'plan'))
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [phone, setPhone] = useState(false)
  const [tab, setTab] = useState<typeof tabs[number]['id']>('preview')
  const [inspecting, setInspecting] = useState(false)
  const selectionKey = 'selection-' + initial.project.id
  const [selection, setSelection] = useState<Selection | null>(() => {
    const prior = recall<{ version:string, target:Selection } | null>(selectionKey, null)
    return prior && prior.version === initial.active?.id ? prior.target : null
  })
  function clearSelection() {
    setSelection(null)
    remember(selectionKey, null)
  }
  const [split, setSplit] = useState<number>()
  const composer = useRef<{ suggest: (text:string) => boolean }>(null)
  const history = useRef<HTMLDialogElement>(null)
  const details = useRef<HTMLDialogElement>(null)
  const restore = useRef<HTMLDialogElement>(null)
  function switchToPreview(target: 'preview' | 'checks' = 'preview', completed = false) {
    setTab(target)
    // A background completion should never close the keyboard on a pending message.
    if (!completed || !document.activeElement?.closest('.reply')) setMobilePreview(true)
    setInspecting(false)
  }
  const state = useWorkspace(initial, switchToPreview)
  const { workspace, project, running, active, past, version, pending, saving, changed } = state
  const busy = pending || saving || !!state.unsaved
  const draft = !workspace.jobs.length
  const current = !past && !running && !busy && !changed
  const chatHidden = expanded || hidden || standalone
  const { id, title } = project
  const checks = useChecks(id, version, !standalone, state.recordCheck)
  const selectedVersion = useRef(active?.id)
  useEffect(() => {
    if (selectedVersion.current !== active?.id) clearSelection()
    selectedVersion.current = active?.id
  }, [active?.id])
  function suggest(text: string) {
    if (!composer.current?.suggest(text)) {
      state.setError('输入框内容较长，请先整理现有文字再添加建议。')
      return
    }
    setInspecting(false)
    clearSelection()
    setMobilePreview(false)
    setExpanded(false)
    setHidden(false)
  }
  function showReport(item: VersionInfo) {
    if (item.id === version?.id) switchToPreview('checks')
    else void state.view(item, 'checks')
  }
  function inspect() {
    setTab('preview')
    setMobilePreview(true)
    setInspecting(!inspecting)
  }
  function selected(next: Selection) {
    remember(selectionKey, { version:active?.id, target:next })
    setSelection(next)
    setMobilePreview(false)
    setInspecting(false)
    setExpanded(false)
    setHidden(false)
  }
  function escape() { setInspecting(false); setExpanded(false) }
  function view(item: VersionInfo) { history.current?.close(); void state.view(item) }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escape()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const queue = state.dataQueue
  const warnings = <>
    {state.error && <div className="work-error" role="alert"><CircleAlert size={16}/><span>{state.error}</span>
      <button className="link" onClick={() => location.reload()}>刷新</button>
      <button className="icon" aria-label="关闭错误" onClick={() => state.setError('')}><X size={15}/></button>
    </div>}
    {state.unsaved && <div className="work-error save-error" role="alert">
      <CircleAlert size={15}/><span>有未保存的应用数据。{queue.failure} 仅在本标签页暂存，关闭前请下载。</span>
      <button className="link" onClick={queue.retry} disabled={pending}>重试</button>
      <button className="link" onClick={() => exportData(title + '-未保存',state.unsaved)}>下载暂存</button>
      <button className="link" onClick={state.refresh} disabled={pending}>放弃并重载</button>
    </div>}
  </>
  function canvas() {
    if (queue.waiting) return <div className="blank-stage" role="status">{saving ? '正在保存上一版的数据…' : '请先处理尚未保存的数据。'}</div>
    return version ? <Preview key={version.id + '-' + state.refreshId} version={version}
      data={workspace.data} dataQueue={queue} inspect={inspecting && tab === 'preview'} historical={!!past}
      onSelect={selected} onEscape={escape} onReload={state.refresh}/>
      : <div className="blank-stage">
        <img src="/workbench.svg" width="170" height="78" alt=""/>
        <h2>{running ? stageLabel(running) : draft ? '准备好构建了吗？' :
          workspace.jobs.at(-1)?.kind === 'plan' && workspace.jobs.at(-1)?.status === 'complete' ? '确认计划后即可构建' : '等待构建应用'}</h2>
        <p>{running ? running.kind === 'plan' ? '稍后可以在对话中编辑和确认计划。' : '生成完成后，应用会在这里打开。' :
          '构建后可以直接操作应用、查看代码并继续修改。'}</p>
        {running && <div className="working-bar"><i/></div>}
      </div>
  }
  if (standalone) return <main className="standalone">{warnings}{canvas()}</main>

  return <main className={'studio' + (mobilePreview ? ' mobile-preview' : '') + (chatHidden ? ' chat-hidden' : '') + (expanded ? ' expanded' : '')}>
    <header className="studio-nav">
      <a href={recall<{ id?: string }>('library', {}).id === initial.project.id ? '/projects#return-' + initial.project.id : '/projects'} className="text-link" aria-label="项目"><ArrowLeft size={17}/><span>项目</span></a>
      <span className="rule"/>
      <button className="project-name" onClick={() => details.current?.showModal()} title="项目设置" disabled={draft}>
        <h1>{title}</h1>{!draft && <ChevronDown size={14}/>}
      </button>
      <button className="icon star-project" title={project.favorite ? '取消收藏' : '收藏项目'} aria-pressed={project.favorite}
        disabled={pending || draft}
        onClick={() => state.action(async () => state.applyProject(await api.update(id, { favorite:!project.favorite,revision:project.revision })))}>
        <Star size={16} fill={project.favorite ? 'currentColor' : 'none'}/>
      </button>
      <span className="spacer"/>
      {state.reconnecting && <span className="reconnecting"><LoaderCircle size={14} className="spin"/>重新连接中</span>}
      {!!version && <>
        <button className="tool versions" onClick={() => history.current?.showModal()} title="版本历史" aria-label="版本历史">
          <History size={16}/><span>版本历史</span><small>v{version.number}</small>
        </button>
        <button className="tool export" onClick={() => exportPage(title, changed && state.edits ? { ...version, files:state.edits } : version)}
          title={changed ? '下载包含未保存代码的 HTML' : '下载独立 HTML，不含应用数据'} aria-label="下载应用">
          <Download size={16}/><span>下载应用</span>
        </button>
        {!past && <a className="primary visit" href={projectURL(id) + '/preview'} target="_blank" rel="noopener noreferrer"
          aria-label="在新标签页打开当前应用" title="打开当前版本"><span>打开应用</span><ArrowUpRight size={16}/></a>}
      </>}
    </header>
    <div className="mobile-modes">
      <button aria-pressed={!mobilePreview} onClick={() => { setMobilePreview(false); setInspecting(false); setHidden(false) }}>
        <MessageSquare size={15}/>{draft ? '需求' : '对话'}{running && <LoaderCircle size={13} className="spin"/>}
      </button>
      <button aria-pressed={mobilePreview} onClick={() => setMobilePreview(true)}><Monitor size={15}/>工作区</button>
    </div>
    {warnings}
        {past && active && <div className="past-note"><span>回看 v{past.number} · 操作不会保存</span>
          <button className="link" disabled={pending} onClick={() => view(active)}>返回当前</button>
          <button className="primary" disabled={!!running || busy} onClick={() => restore.current?.showModal()}>恢复此版</button>
        </div>}
    <div className="studio-body" style={split ? { '--split':split + 'px' } as CSSProperties : undefined}>
      <aside className="chat-pane" aria-label="创作对话">
        {draft ? <Brief project={project} onSave={state.applyProject} running={!!running}
          launch={async (kind,p) => { await state.send({ kind, instruction:p.prompt },p) }}/>
          : <>
            <div className="chat-head">
              <h2><MessageSquare size={16}/>对话</h2>
              <button className="tool" onClick={() => details.current?.showModal()}><FilePenLine size={15}/>项目需求</button>
            </div>
            <Chat workspace={workspace} selection={past ? null : selection} composer={composer} acknowledged={state.acknowledged} onCheck={showReport}
              checking={!past && checks.pending} clear={clearSelection} disabled={busy || !!past || changed}
              open={!chatHidden && (!mobilePreview || window.innerWidth > 760)} inspect={inspect} view={view}
              send={async (item, fromComposer, stagedId) => {
                const sent = await state.send(item, project, fromComposer, stagedId)
                if (sent) { clearSelection(); setInspecting(false) }
                return sent
              }} stop={state.stop}/>
          </>}
      </aside>
      <div className="splitter" role="separator" aria-orientation="vertical" aria-label="调整对话宽度"
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) setSplit(Math.max(315, Math.min(e.clientX,window.innerWidth * 0.52)))
        }} onDoubleClick={() => setSplit(undefined)}/>
      <section className="stage" aria-label="应用预览">
        <div className="stage-nav">
          <button className="icon hide-chat" title={hidden ? '展开对话' : '收起对话'} onClick={() => setHidden(!hidden)}>
            {hidden ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
          </button>
          <nav className="stage-tabs" aria-label="应用工作区">
            {tabs.map(({ id: key, name, icon:Icon }) =>
              <button key={key} aria-pressed={tab === key} disabled={key !== 'preview' && !version}
                onClick={() => { setTab(key); setInspecting(false) }}>
                <Icon size={15}/>{name}{key === 'code' && changed && <i/>}
                {key === 'checks' && (checks.pending || reportLabel(version?.verification ?? null) === '检查有提醒') && <i className={checks.pending ? 'busy' : 'attention'}/>}
              </button>)}
          </nav>
          <span className="spacer"/>
          {tab === 'preview' && version && <>
            <button className="icon inspect" title="点选元素" aria-pressed={inspecting} onClick={inspect} disabled={!current}><MousePointer2 size={16}/></button>
            <button className="icon device" title={phone ? '桌面预览' : '手机预览'} aria-pressed={phone} onClick={() => setPhone(!phone)}>
              {phone ? <Monitor size={16}/> : <Smartphone size={16}/>}
            </button>
            <button className="icon" title="刷新预览" disabled={busy || changed} onClick={state.refresh}><RefreshCw size={15}/></button>
          </>}
          <button className="icon" title={expanded ? '退出全屏' : '全屏工作区'} onClick={() => { setExpanded(!expanded); setMobilePreview(true) }}>
            {expanded ? <Minimize size={16}/> : <Expand size={16}/>}
          </button>
        </div>
        {tab === 'preview' && version && !expanded && !inspecting && !queue.waiting &&
          <CheckNotice key={version.id} version={version} checks={checks} open={() => showReport(version)}/>}
        <div className={'surface' + (phone && tab === 'preview' ? ' phone' : '')}>
          <div className="canvas" aria-hidden={tab !== 'preview' || undefined} inert={tab !== 'preview'}>{canvas()}</div>
          {tab === 'code' && version && <Suspense fallback={<span className="status">正在加载代码编辑器…</span>}>
            <Code key={version.id} readonly={!!past || !!running || pending} disabled={busy} dirty={changed}
              source={state.edits ?? version.files} onReset={() => state.setEdits(null)} onChange={state.setEdits} onSave={state.saveCode}/>
          </Suspense>}
          {tab === 'checks' && version && <CheckPanel key={version.id} version={version} checks={checks} canRepair={current} suggest={suggest}/>}
          {tab === 'data' && <div className="data-panel">
            <div className="section-bar"><h2>应用数据</h2><button className="tool" onClick={() => exportData(title,workspace.data.values)}>
              <Download size={15}/>导出 JSON</button></div>
            <p>同一项目的各个版本共用数据。这里显示应用主动保存的内容。</p>
            {Object.keys(workspace.data.values).length ? <pre>{JSON.stringify(workspace.data.values,null,2)}</pre> :
              <div className="data-empty"><Database size={24}/>还没有已保存的数据</div>}
          </div>}
        </div>
      </section>
    </div>
    {!draft && <dialog ref={details} className="help project-dialog" aria-label="编辑项目需求">
      <button className="icon close-dialog" title="关闭设置" onClick={() => details.current?.close()}><X size={17}/></button>
      <Brief key={project.revision} project={project} running={!!running} onSave={p => { state.applyProject(p); details.current?.close() }}/>
    </dialog>}
    <dialog ref={history} className="help history-dialog" aria-label="查看历史版本">
      <div className="section-bar">
        <h2><History size={17}/>版本历史</h2>
        <button className="icon" title="关闭版本历史" onClick={() => history.current?.close()}><X size={17}/></button>
      </div>
      <ul>{workspace.versions.map(v => <li key={v.id}>
        <button className="history-entry" onClick={() => view(v)} aria-current={v.id === version?.id || undefined}>
          <span><b>版本 {v.number}</b>{v.id === active?.id && <small><Check size={13}/>当前</small>}
            <time>{clock.format(v.createdAt)}</time></span>
          <span>{v.notes}</span>
        </button>
      </li>)}</ul>
    </dialog>
    <dialog ref={restore} className="help" aria-label="恢复版本">
      <h2>恢复版本 {past?.number}？</h2>
      <p>恢复后仍可回看其他版本。应用数据保持最新，旧代码可能无法识别新的字段。建议先备份数据。</p>
      <button className="tool" onClick={() => exportData(title,workspace.data.values)}><Download size={15}/>导出当前数据</button>
      <div className="editor-bar">
        <button className="tool" onClick={() => restore.current?.close()}>取消</button>
        <button className="primary" onClick={() => { restore.current?.close(); void state.restore() }}><RotateCcw size={15}/>确认恢复</button>
      </div>
    </dialog>
  </main>
}
