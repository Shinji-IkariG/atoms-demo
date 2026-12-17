import { GenerationContext } from './GenerationContext.ts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { CSSProperties } from 'react'
import {
  ArrowLeft, ArrowUpRight, ChevronDown, CircleAlert, CodeXml, Database, Download,
  Expand, FilePenLine, History, ListChecks, LoaderCircle, MessageSquare, Minimize, Monitor, MousePointer2,
  PanelLeftClose, PanelLeftOpen, RefreshCw, RotateCcw, Smartphone, Star, Target, X,
} from 'lucide-react'
import type { VersionInfo, Workspace } from '../../shared/contracts.ts'
import { api, projectURL, recall, remember } from './client.ts'
import { isProposal } from '../../shared/intent-view.ts'
import { IntentView } from './IntentView.tsx'
import { UseGuide } from './UseGuide.tsx'
import { Rethink, type Source } from './Rethink.tsx'
import { Versions } from './Versions.tsx'
import { Brief } from './Brief.tsx'
import { FirstBuildActivity } from './FirstBuildActivity.tsx'
import { Chat, stageLabel } from './Chat.tsx'
import { ProposalReview } from './ProposalReview.tsx'
import { usePlan } from './PlanCard.tsx'
import type { TextDraft } from './QuickDesign.tsx'
import './quick-design.css'
import { MAX_SOURCE } from '../../shared/limits.ts'
import { ElementStyle } from './ElementStyle.tsx'
import { Preview } from './Preview.tsx'
import type { Selection } from './Preview.tsx'
import { exportPage } from './export.ts'
import { ExportCurrentData, ExportDraft } from './ExportCurrentData.tsx'
import { CheckNotice, CheckPanel, reportLabel } from './CheckPanel.tsx'
import { useChecks } from './useChecks.ts'
import { useWorkspace } from './useWorkspace.ts'

import './follow-work.css'
import './workspace-finish.css'
import './manual-workspace.css'
import './compact-preview.css'

const LiteralEdit = lazy(() => import('./LiteralEdit.tsx').then(module => ({ default:module.LiteralEdit })))
const Code = lazy(() => import('./Code.tsx'))
const tabs = [
  { id:'preview', name:'预览', icon:Monitor },
  { id:'code', name:'代码', icon:CodeXml },
  { id:'data', name:'数据', icon:Database },
  { id:'checks', name:'检查', icon:ListChecks },
  { id:'intent', name:'目标', icon:Target },
] as const
type Props = { initial: Workspace, standalone: boolean }

export function Editor({ initial, standalone }: Props) {
  const [mobilePreview, setMobilePreview] = useState(standalone || (!!initial.active && initial.jobs.at(-1)?.status === 'complete' && !isProposal(initial.jobs.at(-1))))
  const [expanded, setExpanded] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [phone, setPhone] = useState(false)
  const [tab, setTab] = useState<typeof tabs[number]['id']>('preview')
  const [picking, setInspecting] = useState(false)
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
  const [rethink, setRethink] = useState<Source>()
  const [history, setHistory] = useState(false)
  // Keep the preview stationary until the user closes the download note.
  const [download, setDownload] = useState<string>()
  const details = useRef<HTMLDialogElement>(null)
  const restore = useRef<HTMLDialogElement>(null)
  const [restoring, setRestoring] = useState(false)
  async function confirmRestore() {
    // Lock the frame before closing the modal can restore focus to the page.
    flushSync(() => setRestoring(true))
    restore.current?.close()
    try { await state.restore() }
    finally { setRestoring(false) }
  }
  function switchToPreview(target: 'preview' | 'checks' | 'intent' = 'preview', completed = false) {
    setDesign(false)
    setTab(target)
    // A background completion should never close the keyboard on a pending message.
    if (!completed || !document.activeElement?.closest('.reply')) setMobilePreview(true)
    setInspecting(false)
  }
  const state = useWorkspace(initial, switchToPreview)
  const { workspace, project, running, active, past, version, pending, saving, changed } = state
  const manual = workspace.manualTrials === true
  const noAI = manual && version?.contentAI && <span className="manual-ai-state">AI 已关闭</span>
  const exportNotice = (changed ? '含未保存的代码。' : '') +
    '独立 HTML 不含项目数据和在线会话，无法调用 AI。新记录仅在打开文件的浏览器中单独保存。'
  const [design, setDesign] = useState(false)
  const [editingText, setEditingText] = useState(false)
  const [stylePreview, setStylePreview] = useState('')
  const [editTarget, setEditTarget] = useState<'html' | 'css'>('html')
  const textKey = 'design-' + project.id + '-' + version?.id
  const [stored, setStored] = useState(() => ({ key:textKey, draft:recall<TextDraft | null>(textKey, null) }))
  if (stored.key !== textKey) setStored({ key:textKey, draft:recall<TextDraft | null>(textKey, null) })
  const textDraft = stored.key === textKey && typeof stored.draft?.text === 'string' ? stored.draft : null
  function updateText(value: TextDraft | null) {
    setStored({ key:textKey, draft:value })
    if (!remember(textKey, value)) state.setError('无法更新本标签页的文字草稿，请在离开前复制文字。')
  }
  function openDesign() {
    setFollowing(false)
    setInspecting(false)
    setMobilePreview(true)
    setDesign(true)
    setTab('code')
  }
  const busy = pending || saving || !!state.unsaved
  const versionJob = version && workspace.jobs.find(job => job.id === version.id)
  const brief = versionJob?.blueprint
  const { following, setFollowing } = state
  const last = workspace.jobs.at(-1)
  const plan = usePlan(!manual && isProposal(last) && last?.baseId === project.activeId && !running ? last : undefined)
  const { pendingPlan } = plan
  const draft = !workspace.jobs.length
  const current = !past && !running && !busy && !changed
  const canPick = current && !pendingPlan
  const editableTarget = active && selection && !past && !running && !changed && !textDraft && !pendingPlan &&
    (selection.selector === 'body' || selection.selector.startsWith('body > ')) ? selection : null
  function stageSelected(field:'css'|'html', value:string) {
    if (!active || !editableTarget || !canPick) return false
    const files = { ...active.files, [field]:field === 'css' ? active.files.css + '\n' + value + '\n' : value }
    if (files.html.length + files.css.length + files.js.length > MAX_SOURCE) {
      state.setError('暂存后的代码超出容量，请先精简内容。')
      return false
    }
    state.setEdits(files)
    setEditTarget(field)
    setStylePreview('')
    clearSelection()
    setInspecting(false)
    setMobilePreview(true)
    setDesign(false)
    setTab('code')
    return true
  }
  const inspecting = picking && canPick && tab === 'preview'
  const canReview = canPick && !selection && !textDraft && !editingText && !inspecting && !stylePreview
  useEffect(() => {
    if (pendingPlan) setInspecting(false)
  }, [pendingPlan])
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width:760px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(max-width:760px)')
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const chatHidden = expanded || hidden || standalone
  const { id, title } = project
  const checks = useChecks(id, version, !standalone, state.recordCheck)
  const selectedVersion = useRef(active?.id)
  useEffect(() => {
    if (selectedVersion.current !== active?.id) clearSelection()
    selectedVersion.current = active?.id
  }, [active?.id])
  function suggest(text: string) {
    if (manual) return false
    if (!composer.current?.suggest(text)) {
      state.setError('输入框内容较长，请先整理现有文字再添加建议。')
      return false
    }
    setInspecting(false)
    clearSelection()
    setMobilePreview(false)
    setExpanded(false)
    setHidden(false)
    return true
  }
  function showReport(item: VersionInfo) {
    setFollowing(false)
    if (item.id === version?.id) switchToPreview('checks')
    else void state.view(item, 'checks')
  }
  function inspect() {
    if (!canPick) return
    setTab('preview')
    setMobilePreview(true)
    setInspecting(!inspecting)
  }
  function selected(next: Selection) {
    if (!inspecting) return
    remember(selectionKey, { version:active?.id, target:next })
    setSelection(next)
    setMobilePreview(false)
    setInspecting(false)
    setExpanded(false)
    setHidden(false)
  }
  function escape() { setDownload(undefined); setInspecting(false); setExpanded(false) }
  function view(item: VersionInfo) {
    setFollowing(false)
    setHistory(false)
    if (item.id === version?.id) switchToPreview()
    else void state.view(item)
  }
  function openRethink() {
    const job = active && workspace.jobs.find(j => j.id === active.id)
    const approved = active && job?.kind === 'build' && job.status === 'complete' && job.plan
      ? { number:active.number, plan:job.plan } : undefined
    setRethink({ project, approved })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) escape()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const queue = state.dataQueue
  const accessNotice = state.jobAccess && <div className="work-error job-access" role="alert">
    <span>{state.jobAccess.signIn ? '进度同步已暂停。请重新验证后回到这里重试。' : state.jobAccess.message}</span>
    <div className="job-access-actions">
      {state.jobAccess.signIn && <a className="text-link" href="/" target="_blank" rel="noopener noreferrer">
        在新标签页验证<ArrowUpRight size={14} aria-hidden="true"/>
      </a>}
      <button className="link" onClick={state.retryJob}>重试</button>
    </div>
  </div>
  const warnings = <>
    {accessNotice}
    {!accessNotice && state.error && <div className="work-error" role="alert"><CircleAlert size={16}/><span>{state.error}</span>
      <button className="link" onClick={() => location.reload()}>刷新</button>
      <button className="icon" aria-label="关闭错误" onClick={() => state.setError('')}><X size={15}/></button>
    </div>}
    {state.unsaved && <div className="work-error save-error" role="alert">
      <CircleAlert size={15}/><span>有未保存的应用数据。{queue.conflict
        ? '应用版本或数据已更新，旧版更改无法直接写入。请先下载本地副本。选择“放弃并重载”将丢弃本地更改，重载服务器已保存的数据。'
        : queue.failure}
        {queue.memoryOnly ? '最新数据仅在内存中，刷新或离开会丢失，请先下载。' : '仅在本标签页暂存，关闭前请下载。'}</span>
      {!queue.conflict && <button className="link" onClick={queue.retry} disabled={pending}>重试</button>}
      <ExportDraft title={title} data={state.unsaved} label={queue.memoryOnly ? '下载最新数据' : '下载暂存'}/>
      <button className="link" onClick={state.refresh} disabled={pending}>放弃并重载</button>
      {queue.conflict && <button className="link" onClick={queue.retry} disabled={pending}>仍要重试</button>}
    </div>}
  </>
  function canvas() {
    if (queue.waiting) return <div className="blank-stage" role="status">{saving ? '正在保存上一版的数据…' : '请先处理尚未保存的数据。'}</div>
    return version ? <Preview key={version.id + '-' + state.refreshId} version={version}
      restoring={restoring} stylePreview={editableTarget ? stylePreview : ''}
      projectId={id} projectTitle={title} revision={project.revision} manual={manual}
      onRuntimeFeedback={!standalone && !manual && !draft && canReview && project.activeId === version.id
        ? () => suggest('请修复应用运行时出现的错误，保留已有数据。触发错误的操作是（请补充实际操作）：')
        : undefined}
      contentGrant={!manual && workspace.contentEnabled === true && project.activeId === version.id && !past}
      contentEnabled={!past && !running && !pending && !changed && !history && !rethink && tab === 'preview' &&
        (standalone || !mobile || mobilePreview)}
      data={workspace.data} dataQueue={queue} inspect={inspecting} historical={!!past}
      onSelect={selected} onEscape={escape} onReload={state.refresh}/>
      : manual && !running ? <div className="blank-stage">
        <img src="/workbench.svg" width="170" height="78" alt=""/>
        <h2>当前项目还没有应用</h2>
        <p>手动模式可编辑需求，不会生成应用。打开示例即可试用、修改代码并保存记录。</p>
        <a className="primary" href="/#trial-heading" target="_blank" rel="noopener noreferrer">查看示例<ArrowUpRight size={15}/></a>
      </div>
      : !standalone && running?.kind === 'build' ? <FirstBuildActivity key={running.id} job={running} prompt={project.prompt}
        following={following} reconnecting={state.reconnecting}/>
      : <div className="blank-stage">
        <img src="/workbench.svg" width="170" height="78" alt=""/>
        <h2>{running ? stageLabel(running) : draft ? '准备好构建了吗？' :
          pendingPlan ? '确认计划后即可构建' : '等待构建应用'}</h2>
        <p>{running ? running.kind === 'plan' ? '稍后可以在对话中编辑和确认计划。' : following ? '生成完成后，应用会在这里打开。' : '可以在对话中查看结果。' :
          pendingPlan ? '请在对话中核对方案并确认构建。' : '构建后可以直接操作应用、查看代码并继续修改。'}</p>
        {running && <div className="working-bar"><i/></div>}
      </div>
  }
  const guide = version && !queue.waiting && tab === 'preview' &&
    (standalone || !mobile || mobilePreview) && <UseGuide key={version.id} version={version} brief={brief} manual={manual}
      historical={!!past || project.activeId !== version.id} enabled={workspace.contentEnabled === true}
      paused={inspecting ? '请先退出点选元素。' : changed ? '请先保存或撤销代码修改。' :
        running || pending ? '请等当前操作完成后再试。' : ''}/>
  if (standalone) return <main className="standalone">
    <header className="preview-actions">
      <a href={projectURL(id)} className="text-link"><ArrowLeft size={15}/>返回编辑</a>
      <strong title={title}>{title}</strong>
      {noAI}
      {guide}
    </header>
    {warnings}{canvas()}
  </main>

  const mode = !manual && workspace.contentEnabled === false ? 'unavailable'
    : workspace.contentEnabled === true ? 'local' : 'unknown'
  // Both review surfaces forward the same per-proposal veto. Retries keep the stored decision.
  const constraint = plan.draft.manualOnly === true ? { manualOnly:true as const } : {}
  return <GenerationContext.Provider value={mode}>
  <main className={'studio' + (mobilePreview ? ' mobile-preview' : '') + (chatHidden ? ' chat-hidden' : '') + (expanded ? ' expanded' : '')}>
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
      {noAI}
      {state.reconnecting && <span className="reconnecting"><LoaderCircle size={14} className="spin"/>重新连接中</span>}
      {!manual && !active && !past && last && (plan.proposal || (last.kind === 'plan' && last.status === 'running')) &&
        <ProposalReview accessNotice={accessNotice} key={last.id} job={last} plan={plan} error={state.error} stop={state.stop} refresh={state.refresh}
          reconnecting={state.reconnecting} message={recall('message-' + project.id, '')}
          auto={last.kind === 'build' || recall('review-' + project.id, true)}
          disabled={busy || changed || !!textDraft || editingText || !!stylePreview}
          send={(kind,body) => {
            const source = { proposalId:last.id, selection:last.selection ?? undefined }
            if (kind === 'plan') remember('review-' + project.id, true)
            return state.send(kind === 'build'
              ? { ...source, ...constraint, kind, instruction:last.instruction, plan:body }
              : { ...source, kind, instruction:body })
          }}/>
      }
      {!!version && <>
        <button className="tool versions" onClick={() => setHistory(true)} title="版本历史" aria-label="版本历史">
          <History size={16}/><span>版本历史</span><small>v{version.number}</small>
        </button>
        <button className="tool export" onClick={() => {
          exportPage(title, changed && state.edits ? { ...version, files:state.edits } : version)
          setDownload(exportNotice)
        }} title={exportNotice} aria-label="下载应用" aria-description={exportNotice}>
          <Download size={16}/><span>下载应用</span>
        </button>
        {!past && <a className="primary visit" href={projectURL(id) + '/preview'} target="_blank" rel="noopener noreferrer"
          aria-label="在新标签页打开当前应用" title="打开当前版本"><span>{mobile ? '打开' : '打开应用'}</span><ArrowUpRight size={16}/></a>}
      </>}
    </header>
    {download && <div className="download-notice">
      <span role="status">{download}</span>
      <button className="icon" aria-label="关闭下载说明" onClick={() => setDownload(undefined)}><X size={16}/></button>
    </div>}
    <div className="mobile-modes">
      <button aria-description={pendingPlan ? '待确认' : undefined} aria-pressed={!mobilePreview} onClick={() => { setFollowing(false); setMobilePreview(false); setInspecting(false); setHidden(false) }}>
        <MessageSquare size={15}/>{draft ? '需求' : manual ? '记录' : '对话'}
        {pendingPlan && <span className="plan-badge" aria-hidden="true">待确认</span>}{running && <LoaderCircle size={13} className="spin"/>}
      </button>
      <button aria-pressed={mobilePreview} onClick={() => { setFollowing(false); setMobilePreview(true) }}><Monitor size={15}/>工作区</button>
    </div>
    {running && <div className="follow-work">
      <button role="switch" aria-checked={following} onClick={() => setFollowing(!following)}>
        <span aria-hidden="true"/>跟随智能体
      </button>
      {following ? <>
        <strong aria-live="polite">{stageLabel(running)}</strong>
        <span title={running.instruction}>{running.instruction}</span>
      </> : <span>后台{running.kind === 'plan' ? '规划' : '构建'}中 · 保持当前视图</span>}
    </div>}
    {warnings}
        {past && active && <div className="past-note"><span>{restoring ? '正在恢复版本…' : `回看 v${past.number} · 操作不会保存`}</span>
          <button className="link" disabled={pending} onClick={() => view(active)}>返回当前</button>
          <button className="primary" disabled={!!running || busy} onClick={() => restore.current?.showModal()}>恢复此版</button>
        </div>}
    <div className="studio-body" style={split ? { '--split':split + 'px' } as CSSProperties : undefined}>
      <aside className="chat-pane" aria-label={manual ? draft ? '编辑需求' : '项目记录' : '创作对话'}>
        {draft ? <Brief manual={manual} project={project} onSave={state.applyProject} running={!!running}
          launch={manual ? undefined : async (kind,p) => { await state.send({ kind, instruction:p.prompt },p) }}/>
          : <>
            <div className="chat-head">
              <h2>{manual ? <><History size={16}/>项目记录</> : <><MessageSquare size={16}/>对话</>}</h2>
              <button className="tool" onClick={() => details.current?.showModal()}><FilePenLine size={15}/>项目需求</button>
            </div>
            {textDraft && !past && <button className="tool design-entry" onClick={openDesign}>文字尚未暂存，返回修改</button>}
            {active && editableTarget && <section className="picked-tools" aria-label="修改选中元素">
              {editableTarget.staticText && <Suspense fallback={null}>
                <LiteralEdit key={active.id + editableTarget.selector} html={active.files.html} selection={editableTarget}
                  disabled={!canPick || !!stylePreview} onEditing={setEditingText} onApply={html => stageSelected('html', html)}/>
              </Suspense>}
              <ElementStyle selection={editableTarget} disabled={!canPick || editingText} onPreview={setStylePreview}
                onApply={css => stageSelected('css', css)}/>
              {stylePreview && <small>{mobile ? '切到工作区查看效果。' : '已在原预览试用。'}暂存到代码后可保存为新版本。</small>}
            </section>}
            <Chat reconnecting={state.reconnecting} plan={plan} workspace={workspace} onIdea={!manual && current && !textDraft && !editingText && !inspecting ? suggest : undefined} selection={past ? null : selection} composer={composer} acknowledged={state.acknowledged} onCheck={showReport}
              inspecting={inspecting} checking={!past && checks.pending} clear={clearSelection} disabled={busy || !!past || changed || !!textDraft || editingText || !!stylePreview}
              open={!chatHidden && (!mobilePreview || window.innerWidth > 760)} inspect={inspect} view={view} rethink={openRethink}
              reviewApproved={canReview ? () => { setFollowing(false); setHistory(false); switchToPreview('intent') } : undefined}
              send={async (item, fromComposer, stagedId) => {
                if (manual || textDraft || editingText || stylePreview) return false
                const reviewing = pendingPlan && (item.plan || item.kind === 'plan') ? plan.proposal : undefined
                const request = reviewing
                  ? { ...item, proposalId:reviewing.id, ...(item.kind === 'build' ? constraint : {}) }
                  : item
                if (reviewing && item.kind === 'plan') remember('review-' + project.id, false)
                const sent = await state.send(request, project, fromComposer, stagedId)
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
          <button className="icon hide-chat" title={(hidden ? '展开' : '收起') + (manual ? draft ? '需求' : '记录' : '对话')} onClick={() => {
            if (!hidden) setMobilePreview(true)
            setHidden(!hidden)
          }}>
            {hidden ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
          </button>
          <nav className={brief ? 'stage-tabs has-intent' : 'stage-tabs'} aria-label="应用工作区">
            {tabs.filter(item => item.id !== 'intent' || brief).map(({ id: key, name, icon:Icon }) =>
              <button key={key} aria-pressed={tab === key} disabled={key !== 'preview' && !version}
                onClick={() => { setFollowing(false); if (key !== tab) setDesign(false); setTab(key); setInspecting(false) }}>
                <Icon size={15}/>{name}{key === 'code' && changed && <i/>}
                {key === 'checks' && (checks.pending || reportLabel(version?.verification ?? null) === '检查有提醒') && <i className={checks.pending ? 'busy' : 'attention'}/>}
              </button>)}
          </nav>
          <span className="spacer"/>
          {tab === 'preview' && version && !past && !running &&
            <button className="tool design-entry workspace-edit" disabled={busy} onClick={openDesign}
              title="修改文本与主题" aria-label="修改文本与主题">
              <FilePenLine size={15}/><span>修改<span>文本与主题</span></span>
            </button>}
          {guide}
          {tab === 'preview' && version && <>
            <button className="icon inspect" title="点选元素" aria-pressed={inspecting} onClick={inspect} disabled={!canPick}><MousePointer2 size={16}/></button>
            <button className="icon device" title={phone ? '桌面预览' : '手机预览'} aria-pressed={phone} onClick={() => setPhone(!phone)}>
              {phone ? <Monitor size={16}/> : <Smartphone size={16}/>}
            </button>
            <button className="icon" title="刷新预览" disabled={busy || changed} onClick={state.refresh}><RefreshCw size={15}/></button>
          </>}
          <button className="icon" title={expanded ? '退出全屏' : '全屏工作区'} onClick={() => { setExpanded(!expanded); setMobilePreview(true) }}>
            {expanded ? <Minimize size={16}/> : <Expand size={16}/>}
          </button>
        </div>
        {/* Keep the iframe and its hit targets stationary when entering or leaving point selection. */}
        {tab === 'preview' && version && !expanded && !queue.waiting &&
          <CheckNotice key={version.id} version={version} checks={checks} open={() => showReport(version)}/>}
        <div className={'surface' + (phone && tab === 'preview' ? ' phone' : '')}>
          <div className="canvas" aria-hidden={tab !== 'preview' || undefined} inert={tab !== 'preview'}>{canvas()}</div>
          {tab === 'code' && version && <Suspense fallback={<span className="status">正在加载代码编辑器…</span>}>
            <Code {...{ manual }} key={version.id} initialFile={changed ? editTarget : 'html'} design={design} setDesign={setDesign} textDraft={textDraft} updateText={updateText}
              title={title} version={version} readonly={!!past || !!running || pending} disabled={busy} dirty={changed}
              source={state.edits ?? version.files} onReset={() => state.setEdits(null)} onChange={state.setEdits} onSave={state.saveCode}/>
          </Suspense>}
          {tab === 'checks' && version && <CheckPanel key={version.id} version={version} checks={checks} canRepair={canPick} suggest={manual ? undefined : suggest}/>}
          {tab === 'intent' && version && brief &&
            <IntentView key={version.id} checking={!past && checks.pending} projectId={id} version={version} brief={brief} manual={manual} suggest={!manual && canReview ? suggest : undefined} {...{ job:versionJob, jobs:workspace.jobs }}/>}
          {tab === 'data' && <div className="data-panel">
            <div className="section-bar"><h2>应用数据</h2><ExportCurrentData key={id} id={id} label="导出 JSON"/></div>
            <p>同一项目的各个版本共用数据。这里显示当前页面的数据快照，可能落后于其他窗口。导出 JSON 和恢复前备份都会读取服务端最新已保存的数据，不会覆盖正在编辑的内容。</p>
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
    {rethink && <Rethink {...rethink} manual={manual} close={() => setRethink(undefined)}/>}
    {history && <Versions workspace={workspace} versionId={version?.id} view={view} close={() => setHistory(false)}
      blocked={running ? '本轮结束后可以创建副本。' : changed ? '请先保存或还原代码再创建副本。' :
        busy || queue.waiting ? '请先处理未保存的内容或等待操作完成。' : ''}/>}
    <dialog ref={restore} className="help" aria-label="恢复版本">
      <h2>恢复版本 {past?.number}？</h2>
      <p>恢复后仍可回看其他版本。应用数据保持最新，旧代码可能无法识别新的字段。建议先备份数据。</p>
      {past?.contentAI && !active?.contentAI && <p>{mode === 'local' && !manual
        ? '恢复后将重新启用此版的应用内 AI。恢复本身不会发送内容，每次生成仍需单独确认。'
        : '此版包含应用内 AI。能否使用取决于工作区设置，恢复本身不会发送内容。'}</p>}
      <ExportCurrentData key={id} id={id} label="导出当前数据"/>
      <div className="editor-bar">
        <button className="tool" onClick={() => restore.current?.close()}>取消</button>
        <button className="primary" onClick={confirmRestore}><RotateCcw size={15}/>确认恢复</button>
      </div>
    </dialog>
  </main>
  </GenerationContext.Provider>
}
