import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertCircle, ArrowUp, ArrowUpRight, Check, ChevronDown, Circle, ClipboardCheck, CodeXml, CopyPlus, FileText,
  ListChecks, LoaderCircle, MousePointer2, Plus, Quote, RotateCcw, Square, X,
} from 'lucide-react'
import type { Job, Mode, Provider, StartJob, VersionInfo, Workspace } from '../../shared/contracts.ts'
import { isProposal } from '../../shared/intent-view.ts'
import { approvedCriteria } from './approved-criteria.ts'
import { PlanCard, OldPlan, usePlan } from './PlanCard.tsx'
import { MAX_PROMPT } from '../../shared/limits.ts'
import type { Selection } from './Preview.tsx'
import { reportLabel } from './CheckPanel.tsx'
import { ModeMenu } from './ModeMenu.tsx'
import { connectionFailure, failureNotes } from './connection-hints.ts'
import { api, recall, remember } from './client.ts'
import { onSaveKey, saveKey } from './ui.ts'
import { RevisionQueue, loadQueue, queueLimit, type Staged } from './RevisionQueue.tsx'
import { revisionSummary } from './revision.ts'
import './work-progress.css'

const clock = new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', hour12:false })
const phaseLabels = {
  discovery:'理解需求', design:'设计业务流程', compose:'实现应用', review:'核对功能与方案', repair:'修正关键问题',
}
const stageLabels = {
  accepted: '已接收需求', generating: 'Codex 正在生成', checking: '检查输出',
  complete: '已完成', failed: '生成未完成', stopped: '已停止',
}
export function stageLabel(job: Job) {
  const stage = job.events.at(-1)?.stage ?? 'accepted'
  const phase = job.events.at(-1)?.phase
  if (stage === 'generating' && phase) return '正在'+phaseLabels[phase]
  if (stage === 'generating') return job.kind === 'plan' ? '正在整理计划' : '正在处理构建需求'
  if (stage === 'checking') return job.kind === 'plan' ? '正在检查方案' : '正在检查生成结果'
  return stageLabels[stage]
}
function buildContext(job: Job) {
  switch (job.events.at(-1)?.phase) {
    case 'design': return '确认哪些操作要共享记录，以及各个环节如何交接。'
    case 'review': return '对照需求检查业务动作、数据保存和可用能力。实际试用结果会在生成后单独显示。'
    case 'repair': return '只修正发现的问题，保留其余功能。'
  }
  switch (job.events.at(-1)?.stage) {
    case 'accepted': return '服务器已收到需求，等待开始生成。'
    case 'generating': return job.plan ? '正在按已批准的方案生成应用代码。' : '正在根据需求生成应用方案或代码。'
    case 'checking': return '已收到生成结果，正在检查能否保存。'
  }
}
function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - start)/1000))
  return <span role="timer">已用 {seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}{seconds % 60} 秒</span>
}
export type Instruction = Pick<StartJob, 'kind' | 'instruction' | 'plan' | 'selection' | 'proposalId' | 'retryOf' | 'manualOnly'>
type Props = {
  reconnecting:boolean, plan:ReturnType<typeof usePlan>,
  workspace: Workspace, disabled: boolean, selection: Selection | null, inspecting: boolean, clear: () => void,
  send: (input: Instruction, fromComposer?: boolean, stagedId?: string) => Promise<boolean>, stop: () => void, view: (version: VersionInfo) => void,
  reviewApproved?: () => void, rethink: () => void, inspect: () => void, open: boolean, checking:boolean, onCheck: (version: VersionInfo) => void,
  onIdea?: (text:string) => void,
  acknowledged:Job | null, composer:React.Ref<{ suggest: (text:string) => boolean }>,
}
export function Chat({ reconnecting, plan, workspace, onIdea, disabled, selection, inspecting, clear, send, stop, view, rethink, reviewApproved, inspect, open, composer, onCheck, checking, acknowledged }: Props) {
  const { project, jobs, versions, active } = workspace
  const failureId = jobs.findLast(job => job.requiresRuntimeAI === true || connectionFailure(job))?.id
  const [provider, setProvider] = useState<Provider | null>()
  useEffect(() => {
    setProvider(undefined)
    if (!failureId) return
    let active = true
    api.health().then(health => {
      if (active) setProvider(health.provider)
    }).catch(() => { if (active) setProvider(null) })
    return () => { active = false }
  }, [failureId])
  const manual = workspace.manualTrials === true
  const running = jobs.find(job => job.status === 'running')
  const modeKey = 'mode-' + project.id
  const [mode, setMode] = useState<Mode>(() => recall<Mode>(modeKey, 'build') === 'plan' ? 'plan' : 'build')
  function changeMode(next: Mode) { setMode(next); remember(modeKey, next) }
  const key = 'message-' + project.id
  const [message, setText] = useState(() => recall(key, ''))
  const stagedKey = 'staged-' + project.id
  const [queue, setQueue] = useState(() => loadQueue(stagedKey))
  const staged = queue[0]
  const full = queue.length >= queueLimit
  const sendLabel = active ? '基于 v' + active.number + ' 发送' : '作为首版发送'
  const [issue, setIssue] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const last = jobs.at(-1)
  const mayStage = running?.kind === 'build' && mode === 'build' && !selection
  const waitingHint = staged ? '还可以继续写草稿，待发送内容会单独保留'
    : running?.kind === 'plan' ? '先写补充，计划出来后可带入草稿'
    : mayStage ? '继续描述下一步，加入待发送后再手动确认'
    : '可以先写草稿，等本轮结束后再发送'
  const remaining = queue.filter(item => !jobs.some(job => job.id === item.id))
  const submitted = remaining.length !== queue.length
  const { proposal, pendingPlan } = plan
  const conflict = selection && selection.selector !== proposal?.selection ? selection.selector : undefined
  // Keep the IME range in the original draft until the candidate is committed.
  const [composingDraft, setComposingDraft] = useState(false)
  const editingPlan = pendingPlan && !composingDraft
  const text = editingPlan ? plan.cardDraft.extra : message
  const placeholder = pendingPlan ? (message.trim() ? '可点「带入草稿」继续编辑，或另写补充…' : '补充计划细节…')
    : selection ? '想怎样修改这个元素？'
    : running && staged ? '继续写另一条草稿…'
    : running?.kind === 'plan' ? '还有哪些计划细节要补充？'
    : running ? '描述下一步想改什么…'
    : active ? '告诉我下一步想改什么…' : '继续补充你的需求…'
  const planHint = plan.overflow ? '超过 6000 字，请精简计划或补充'
    : message ? '原输入已暂存，退出计划后恢复' : '补充仅暂存，确认后才构建'
  const ideas = !manual && onIdea && !disabled && !running && !selection && !staged && !pendingPlan && mode === 'build'
    ? active?.suggestions : null
  function type(next: string) { setIssue(''); setText(next); remember(key, next || null) }
  function compose(next:string) {
    if (!editingPlan) return type(next)
    setIssue('')
    plan.updateCard({ extra:next })
  }
  function updateStaged(next: Staged[]) {
    const value = next.length > 1 ? next : next[0] ?? null
    if (!remember(stagedKey, value)) {
      setIssue('浏览器无法暂存，原文已保留，请先备份文字。')
      return false
    }
    setIssue('')
    setQueue(next)
    return true
  }
  useEffect(() => {
    // A lost response can be reconciled even after the user reordered the queue.
    if (submitted) {
      setQueue(remaining)
      if (!remember(stagedKey, remaining.length > 1 ? remaining : remaining[0] ?? null)) {
        setIssue('无法保存剩余队列，请先备份文字。')
      }
    }
  }, [queue, jobs])
  function stage() {
    if (!running || !text.trim() || disabled || submitted || pendingPlan) return
    if (full || !mayStage) {
      setIssue(full ? '待发送已满，草稿已保留。' : '请等本轮结束后再发送，输入内容会保留。')
      return
    }
    if (updateStaged([...queue, { id:crypto.randomUUID(), after:running.id, instruction:text.trim() }])) type('')
  }
  async function sendStaged() {
    if (pendingPlan || !staged || running || disabled || selection || submitted) return
    await send({ kind:'build', instruction:staged.instruction }, false, staged.id)
  }
  // Commit focus with the insertion, before a later selection or blur can intervene.
  const [insertion, setInsertion] = useState<{ end:number } | null>(null)
  useLayoutEffect(() => {
    const target = field.current
    if (!target || !insertion) return
    target.focus()
    target.setSelectionRange(insertion.end, insertion.end)
  }, [insertion])
  function insert(input: string) {
    const separator = '\n\n'
    const duplicate = (separator + text + separator).includes(separator + input + separator)
    const next = duplicate ? text : [text.trimEnd(), input].filter(Boolean).join(separator)
    if (next.length > MAX_PROMPT) return false
    compose(next)
    setInsertion({ end:next.length })
    return true
  }
  function bringDraft() {
    const input = message.trim()
    const containsDraft = (value?:string) => value && ('\n' + value + '\n').includes('\n' + input + '\n')
    if ([plan.draft.plan, plan.cardDraft.merged].some(containsDraft)) {
      setIssue('计划里已有这份草稿。')
      return
    }
    // ProposalReview separates copied feedback with a single newline.
    if (containsDraft(text)) {
      setInsertion({ end:text.length })
      return
    }
    if (!insert(input)) setIssue('带入后超过 6000 字，请先精简补充。')
  }
  useEffect(() => {
    if (!acknowledged) return
    if (message.trim() === acknowledged.instruction) { type(''); changeMode('build') }
    clear()
  }, [acknowledged?.id])
  useImperativeHandle(composer, () => ({
    suggest(input) {
      if (!insert(input)) return false
      changeMode('build')
      return true
    },
  }))
  useEffect(() => {
    const box = scroll.current
    if (!box || !open) return
    const card = box.querySelector('.plan-card')
    if (card) card.scrollIntoView({ block:'start' })
    else box.scrollTop = box.scrollHeight
  }, [last?.id, last?.status, open, pendingPlan])
  useEffect(() => {
    if (selection) field.current?.focus({ preventScroll:true })
  }, [selection])
  async function submit() {
    if (composingDraft || !text.trim() || disabled) return
    if (pendingPlan) {
      if (plan.overflow) return
      plan.updateCard({ merged:plan.draft.extra.trim(), extra:'' })
      return
    }
    if (running) return stage()
    const sentText = text
    const ok = await send({ kind: mode, instruction:text.trim(), selection:selection?.selector }, true)
    if (ok && field.current?.value === sentText) { type(''); changeMode('build') }
  }
  return <div className="conversation">
    <div ref={scroll} className="thread" aria-label="项目对话">
      {jobs.map(job => {
        const version = versions.find(v => v.id === job.id)
        const base = versions.find(v => v.id === job.baseId)
        const references = ['项目需求', base && 'v' + base.number + ' 代码', job.plan && '确认的计划', job.selection && '所选元素'].filter(Boolean).join(' · ')
        const live = job.status === 'running'
        const context = live && job.kind === 'build' && buildContext(job)
        const failed = job.status === 'failed'
        const current = active?.id === job.id
        const report = version && current && (checking ? '正在试用新版本' : reportLabel(version.verification))
        const criteriaCount = current && reviewApproved && job.kind === 'build' && job.status === 'complete' && job.blueprint
          ? approvedCriteria(job.plan).length : 0
        const copied = job.kind === 'edit' && job.baseId === null
        const isPlan = job.kind === 'plan'
        const revision = revisionSummary(job.instruction)
        const possible = job === last && job.baseId === project.activeId && !running
        const retryable = !manual && possible && !pendingPlan && job.kind !== 'edit'
        const blocked = retryable && provider === 'service' && job.kind === 'build' && job.requiresRuntimeAI === true
        return <article className="turn" key={job.id}>
          {!copied && <div className="request">
            {job.selection && <span className="ref"><MousePointer2 size={13}/>已选元素</span>}
            {job.plan ? <details className="approval-trace">
              <summary><FileText size={14}/><span>按计划构建</span><small>已批准</small><ChevronDown size={13}/></summary>
              <p>{job.plan}</p>
              <small>{revision ? '本轮方案调整' : '原始需求'}</small>
              <p>{job.instruction}</p>
            </details>
              : revision && isPlan ? <>
                <p>{revision}</p>
                <details><summary>重拟方案 · 完整请求</summary><p>{job.instruction}</p></details>
              </> : <p>{job.instruction}</p>}
            {job.plan && <div className="approval-excerpt">{job.plan.split('\n', 1)[0]}</div>}
          </div>}
          <div className="agent">
            <div className="agent-name">
              <span className="agent-logo">{job.kind === 'edit' ? <CodeXml size={15}/> : <img src="/mark.svg" alt="" width="20" height="20"/>}</span>
              <b>{copied ? '项目副本' : job.kind === 'edit' ? '代码编辑' : 'Codex'}</b>
              <time dateTime={new Date(job.createdAt).toISOString()}>{clock.format(job.createdAt)}</time>
              {!manual && job.kind !== 'edit' && <button className="quote" title="将这条需求追加到输入框" disabled={pendingPlan && disabled} onClick={() => {
                if (!insert(job.plan || job.instruction)) setIssue('添加后超过字数上限，请先精简输入内容。')
              }}><Quote size={13}/>引用需求</button>}
            </div>
            {live ? <div className="work-progress">
              <strong>{isPlan ? '制定计划' : active ? '修改应用' : '构建首版'}</strong>
              {active && <small>当前版本 v{active.number}</small>}
              <p className="job-context">本次参考　{references}</p>
              <div className="job-live">
                <LoaderCircle size={16} className="spin"/><b role="status">{reconnecting && '正在重新连接，上次状态为'}{stageLabel(job)}</b>
                <Elapsed start={job.createdAt}/>
              </div>
              {!reconnecting && context && <p className="job-context">{context}</p>}
              {!manual && !active && <p className="job-context">
                {isPlan ? '目前只生成方案，批准后才会构建应用。' : '目标是生成可试用的应用。'}
                离开页面不会取消任务。可在同一浏览器中重新打开项目，无需重复提交。要取消本次任务，请点「停止」。
              </p>}
              {!manual && <p className="job-context">{waitingHint}</p>}
            </div> : failed || job.status === 'stopped' ? <div className={failed ? 'job-issue' : 'job-stop'}>
              <p>{failed && <AlertCircle size={15}/>}{failureNotes(job, provider ?? undefined)}</p>
              {blocked ? <p className="job-context">此方案需要应用内 AI，服务模式下无法重新发送。请点击「引用需求」改为手动输入，或重新拟定方案。</p>
                : job.plan && job === last && <p className="job-context">{retryable
                ? '重新发送会沿用已批准的方案。也可以引用需求后修改。'
                : '展开「按计划构建」可查看已批准的方案和原始需求。'}</p>}
              {!manual && isPlan && job === last && <p>可引用本次需求继续修改，或展开历史中的「查看计划」找回旧计划。</p>}
              {retryable && !blocked && <button className="tool" disabled={disabled || (job.requiresRuntimeAI === true && provider === undefined)}
                onClick={() => send({ retryOf:job.id, kind:isPlan ? 'plan' : 'build', instruction:job.instruction, plan:job.plan ?? undefined, selection:job.selection ?? undefined })}>
                <RotateCcw size={14}/>重新发送</button>}
            </div> : pendingPlan && job === proposal ?
              <PlanCard state={plan} addsAI={!!active && job.baseId === active.id && active.contentAI !== true && !!job.blueprint?.architecture?.ai}
                disabled={disabled} conflict={conflict} bringDraft={message.trim() ? bringDraft : undefined}
                replan={instruction => send({ kind:'plan', instruction, selection:job.selection ?? undefined })}
                start={plan => send({ kind:'build', instruction:job.instruction, plan, selection:job.selection ?? undefined })}/> :
              isProposal(job) ? <>
                {!manual && job === last && job.baseId !== project.activeId && <p>当前版本已变化，计划已失效，请重新发起。</p>}
                <OldPlan job={job} disabled={disabled || pendingPlan} bring={manual ? undefined : input => {
                  if (!insert(input)) setIssue('带回后超过 6000 字，请先精简输入内容。')
                }}/>
                {!manual && job === proposal && <>
                  {conflict && <p role="alert">已选 {conflict}，请先移除再恢复原计划（{job.selection || '未选元素'}）。</p>}
                  <button className="link" disabled={disabled || !!conflict} onClick={() => plan.update({ dismissed:false })}>恢复计划和补充</button>
                </>}
              </> : !version && <p className="answer">{job.notes}</p>}
            {version && <div className={'delivery' + (current ? ' current' : '')}>
              <button className={'version-card' + (current ? ' active' : '')} onClick={() => view(version)}>
                <span><CodeXml size={17}/></span><b>版本 {version.number}</b>
                <small>{current ? '当前版本' : '查看预览'}</small><ArrowUpRight size={15}/>
              </button>
              <p className="answer">{job.notes}</p>
              {!manual && job.plan && current && job === last && <p className="job-context">可在预览中试用，再回到对话提出修改。</p>}
              {report && <button className="check-link" data-alert={report === '检查有提醒' || undefined} onClick={() => onCheck(version)}>
                {checking ? <LoaderCircle size={14} className="spin"/> : <ListChecks size={15}/>}{report}
                <span>查看 v{version.number} 检查记录</span>
              </button>}
              {current && (!running || !!criteriaCount) && <div className="delivery-actions">
                {!running && <button type="button" className="link rethink-open" aria-haspopup="dialog"
                  onClick={rethink}><CopyPlus size={14}/>按需求新建</button>}
                {!!criteriaCount && <button type="button" className="link rethink-open"
                  onClick={reviewApproved}><ClipboardCheck size={14}/>核对原方案 · {criteriaCount} 项</button>}
                {base && !running && <button className="link compare-base"
                  onClick={() => view(base)}>回看 v{base.number}，与当前 v{version.number} 对比</button>}
              </div>}
            </div>}
            {version && current && project.activeId === job.id && job.status === 'complete' && !!ideas?.length &&
              <div className="version-ideas" role="group" aria-label="下一步建议">
                {ideas.map(({ label, instruction }, index) =>
                  <button key={index} type="button" title={instruction} onClick={() => onIdea?.(instruction)}>
                    <Plus size={14}/>{label}
                  </button>)}
              </div>}
            {job.kind !== 'edit' && <details className="steps" key={job.status} open={live}>
              <summary>{live ? '查看进度' : '执行记录'}<ChevronDown size={13}/></summary>
              {!live && <p className="job-context">本次参考　{references}</p>}
              {job.events.map(({ stage, at, phase }, i) => <div key={i} className={stage}>
                {live && i === job.events.length - 1 ? <LoaderCircle className="spin" size={13}/> :
                  stage === 'failed' ? <AlertCircle size={13}/> : stage === 'stopped' ? <Square size={12}/> :
                  stage === 'complete' ? <Check size={13}/> : <Circle size={13}/>}
                <span>{phase ? '开始' + phaseLabels[phase] : stage === 'generating' ? isPlan ? '开始整理计划' : '开始处理构建需求' :
                  stage === 'checking' ? isPlan ? '开始检查计划' : '开始检查输出' :
                  stage === 'complete' && isProposal(job) ? '方案已生成' :
                  stage === 'complete' && version ? '版本已生成' : stageLabels[stage]}</span>
                <time>+{Math.max(0, (at-job.createdAt)/1000).toFixed(1)}s</time>
              </div>)}
            </details>}
          </div>
        </article>
      })}
    </div>
    {manual ? <div className="manual-tools">
      <strong>手动模式 · AI 已关闭</strong>
      <p>{active ? '可点选预览元素调整样式，或编辑代码并保存新版本。' : '可编辑项目需求，已有记录会保留。'}</p>
      {(message || remaining.length > 0) && <details>
        <summary>本标签页的未发送内容</summary>
        {message && <p>{message}</p>}
        {remaining.map(item => <p key={item.id}>{item.instruction}</p>)}
      </details>}
      {selection && <button className="tool" onClick={clear}><X size={14}/>移除所选元素</button>}
      {active && !disabled && !running && !selection && <button className="tool" onClick={inspect}>
        <MousePointer2 size={14}/>{inspecting ? '取消点选' : '选取预览元素'}
      </button>}
    </div> : <div className="reply">
      {issue && <p className="staged-issue" role="alert">{issue}</p>}
      {staged && !submitted && <div className="staged" aria-label="待发送需求">
        <RevisionQueue queue={queue} disabled={disabled} update={updateStaged}/>
        <div><small>{pendingPlan ? '待发送 · 请先处理计划' : running ? '待发送 · 不会自动发送' : selection ? '请先移除已选元素' :
          staged.after !== active?.id ? '待发送 · 请核对当前版本' : '待发送 · 仅本标签页'}</small>
          {!pendingPlan && !running && <button className="link" disabled={disabled || !!selection} onClick={sendStaged}>
            {sendLabel}{queue.length > 1 && '第 1 条'}
          </button>}
        </div>
      </div>}
      <div className="reply-panel">
        {(!pendingPlan || conflict) && selection && <div className="selection-chip"><MousePointer2 size={13}/>
          <span title={selection.selector} aria-live="polite">{inspecting ? '正在换选，暂用原元素' : '已选择 <' + selection.tag + '>'}</span>
          <button onClick={clear} aria-label="移除所选元素"><X size={14}/></button></div>}
        <textarea aria-label="继续描述需求" ref={field} maxLength={editingPlan ? undefined : MAX_PROMPT} value={text}
          readOnly={editingPlan && disabled} placeholder={placeholder}
          onCompositionStart={() => setComposingDraft(!pendingPlan)}
          onCompositionEnd={() => setComposingDraft(false)}
          onChange={e => compose(e.target.value)} onKeyDown={e => onSaveKey(e, submit)}/>
        <div className="composer-bar">
          {pendingPlan ? <button className="primary plan-add" disabled={composingDraft || !text.trim() || disabled || plan.overflow}
            onClick={submit}>补充到计划</button> : <>
            <ModeMenu value={mode} change={changeMode} disabled={!!running || disabled}/>
            {active && !running && <button title="选取预览元素" className="tool target" disabled={disabled || !!running} onClick={inspect}>
              <MousePointer2 size={15}/><span>选取元素</span></button>}
            {mayStage && <button className="tool stage-next" disabled={!text.trim() || disabled || full || submitted}
              onClick={stage} title="本轮结束后由你确认发送">{full ? '已满 5 条' : '加入待发送'}</button>}
            {running ? <button className="stop" onClick={stop}><Square size={12} fill="currentColor"/>停止</button>
              : <button className="send" title={'发送 (' + saveKey + ' + Enter)'} aria-label="发送" disabled={!text.trim() || disabled}
                onClick={submit}><ArrowUp size={19}/></button>}
          </>}
        </div>
      </div>
      <div className="reply-meta">
        {pendingPlan ? planHint : running ? staged ? '任务在服务器运行，刷新后可继续查看' : mayStage ? saveKey + ' + Enter 加入待发送　·　完成后手动确认' : '任务在服务器运行，刷新后可继续查看' : text.length > MAX_PROMPT - 500 ? text.length + ' / ' + MAX_PROMPT :
          <>{saveKey} + Enter 发送　·　Enter 换行</>}
      </div>
    </div>}
  </div>
}
