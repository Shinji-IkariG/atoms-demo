import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  AlertCircle, ArrowUp, ArrowUpRight, Check, ChevronDown, CodeXml, FileText,
  ListChecks, LoaderCircle, MousePointer2, Pencil, Quote, RotateCcw, Square, X,
} from 'lucide-react'
import type { Job, Mode, StartJob, VersionInfo, Workspace } from '../../shared/contracts.ts'
import { isProposal } from '../../shared/intent-view.ts'
import { PlanCard, OldPlan, usePlan } from './PlanCard.tsx'
import { MAX_PROMPT } from '../../shared/limits.ts'
import type { Selection } from './Preview.tsx'
import { reportLabel } from './CheckPanel.tsx'
import { ModeMenu } from './ModeMenu.tsx'
import { recall, remember } from './client.ts'
import { onSaveKey, saveKey } from './ui.ts'
import './work-progress.css'

interface Staged { id:string, after:string, instruction:string }
const clock = new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', hour12:false })
const stageLabels = {
  accepted: '已接收需求', generating: 'Codex 正在生成', checking: '检查输出',
  complete: '已完成', failed: '生成未完成', stopped: '已停止',
}
export function stageLabel(job: Job) {
  const stage = job.events.at(-1)?.stage ?? 'accepted'
  if (stage === 'generating') return job.kind === 'plan' ? '正在整理计划' : '正在处理构建需求'
  if (stage === 'checking') return job.kind === 'plan' ? '正在检查方案' : '正在检查生成结果'
  return stageLabels[stage]
}
function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - start)/1000))
  return <span>已用 {seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}{seconds % 60} 秒</span>
}
export type Instruction = Pick<StartJob, 'kind' | 'instruction' | 'plan' | 'selection'>
type Props = {
  plan:ReturnType<typeof usePlan>,
  workspace: Workspace, disabled: boolean, selection: Selection | null, clear: () => void,
  send: (input: Instruction, fromComposer?: boolean, stagedId?: string) => Promise<boolean>, stop: () => void, view: (version: VersionInfo) => void,
  inspect: () => void, open: boolean, checking:boolean, onCheck: (version: VersionInfo) => void,
  onIdea?: (text:string) => void,
  acknowledged:Job | null, composer:React.Ref<{ suggest: (text:string) => boolean }>,
}
export function Chat({ plan, workspace, onIdea, disabled, selection, clear, send, stop, view, inspect, open, composer, onCheck, checking, acknowledged }: Props) {
  const { project, jobs, versions, active } = workspace
  const running = jobs.find(job => job.status === 'running')
  const modeKey = 'mode-' + project.id
  const [mode, setMode] = useState<Mode>(() => recall<Mode>(modeKey, 'build') === 'plan' ? 'plan' : 'build')
  function changeMode(next: Mode) { setMode(next); remember(modeKey, next) }
  const key = 'message-' + project.id
  const [message, setText] = useState(() => recall(key, ''))
  const stagedKey = 'staged-' + project.id
  const [staged, setStaged] = useState<Staged | null>(() => recall(stagedKey, null))
  const [issue, setIssue] = useState('')
  const [editing, setEditing] = useState('')
  const edit = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const last = jobs.at(-1)
  const mayStage = running?.kind === 'build' && mode === 'build' && !selection
  const waitingHint = staged ? '还可以继续写草稿，待发送内容会单独保留'
    : running?.kind === 'plan' ? '先写补充，计划出来后可带入草稿'
    : mayStage ? '继续描述下一步，加入待发送后再手动确认'
    : '可以先写草稿，等本轮结束后再发送'
  const submitted = !!staged && jobs.some(job => job.id === staged.id)
  const { proposal, pendingPlan } = plan
  const conflict = selection && selection.selector !== proposal?.selection ? selection.selector : undefined
  const text = pendingPlan ? plan.draft.extra : message
  const placeholder = pendingPlan ? '补充计划细节…'
    : selection ? '想怎样修改这个元素？'
    : running && staged ? '继续写另一条草稿…'
    : running?.kind === 'plan' ? '还有哪些计划细节要补充？'
    : running ? '描述下一步想改什么…'
    : active ? '告诉我下一步想改什么…' : '继续补充你的需求…'
  const planHint = plan.overflow ? '超过 6000 字，请精简计划或补充'
    : message ? '原输入已暂存，退出计划后恢复' : '补充仅暂存，确认后才构建'
  const ideas = onIdea && !disabled && !running && !selection && !staged && !pendingPlan && mode === 'build'
    ? active?.suggestions : null
  function type(next: string) { setIssue(''); setText(next); remember(key, next || null) }
  function compose(next:string) {
    if (!pendingPlan) return type(next)
    setIssue('')
    plan.update({ extra:next })
  }
  function updateStaged(value: Staged | null) {
    if (!remember(stagedKey, value)) {
      setIssue('浏览器无法暂存，原文已保留，请先备份文字。')
      return false
    }
    setIssue('')
    setStaged(value)
    return true
  }
  useEffect(() => {
    // An accepted job, including a replay after a lost response, only clears its own slot.
    if (submitted) {
      remember(stagedKey, null)
      setStaged(null)
      edit.current?.close()
    }
  }, [submitted])
  function stage() {
    if (!running || !text.trim() || disabled) return
    if (staged || !mayStage) {
      setIssue('请等本轮结束后再发送，输入内容会保留。')
      return
    }
    if (updateStaged({ id:crypto.randomUUID(), after:running.id, instruction:text.trim() })) type('')
  }
  async function sendStaged() {
    if (pendingPlan || !staged || running || disabled || selection || submitted) return
    await send({ kind:'build', instruction:staged.instruction }, false, staged.id)
  }
  function insert(input: string) {
    const separator = '\n\n'
    const duplicate = (separator + text + separator).includes(separator + input + separator)
    const next = duplicate ? text : [text.trimEnd(), input].filter(Boolean).join(separator)
    if (next.length > MAX_PROMPT) return false
    compose(next)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(next.length, next.length)
    })
    return true
  }
  function bringDraft() {
    const input = message.trim()
    if (('\n' + plan.draft.plan + '\n').includes('\n' + input + '\n')) {
      setIssue('计划里已有这份草稿。')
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
    if (!text.trim() || disabled) return
    if (pendingPlan) {
      if (plan.overflow) return
      plan.update({ plan:plan.appended, extra:'' })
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
        const failed = job.status === 'failed'
        const current = active?.id === job.id
        const copied = job.kind === 'edit' && job.baseId === null
        const isPlan = job.kind === 'plan'
        const possible = job.baseId === project.activeId && !running
        return <article className="turn" key={job.id}>
          {!copied && <div className="request">
            {job.selection && <span className="ref"><MousePointer2 size={13}/>已选元素</span>}
            {job.plan ? <details><summary><FileText size={14}/>按计划构建<ChevronDown size={13}/></summary><p>{job.plan}</p></details>
              : <p>{job.instruction}</p>}
          </div>}
          <div className="agent">
            <div className="agent-name">
              <span className="agent-logo">{job.kind === 'edit' ? <CodeXml size={15}/> : <img src="/mark.svg" alt="" width="20" height="20"/>}</span>
              <b>{copied ? '项目副本' : job.kind === 'edit' ? '代码编辑' : 'Codex'}</b>
              <time dateTime={new Date(job.createdAt).toISOString()}>{clock.format(job.createdAt)}</time>
              {job.kind !== 'edit' && <button className="quote" title="将这条需求追加到输入框" disabled={pendingPlan && disabled} onClick={() => {
                if (!insert(job.plan || job.instruction)) setIssue('添加后超过字数上限，请先精简输入内容。')
              }}><Quote size={13}/>引用需求</button>}
            </div>
            {live ? <div className="work-progress">
              <strong>{isPlan ? '制定计划' : active ? '修改应用' : '构建首版'}</strong>
              {active && <small>当前版本 v{active.number}</small>}
              <p className="job-context">本次参考　{references}</p>
              <div className="job-live">
                <LoaderCircle size={16} className="spin"/><b role="status">{stageLabel(job)}</b>
                <Elapsed start={job.createdAt}/>
              </div>
              <p className="job-context">{waitingHint}</p>
            </div> : failed || job.status === 'stopped' ? <div className={failed ? 'job-issue' : 'job-stop'}>
              <p>{failed && <AlertCircle size={15}/>}{job.notes}</p>
              {isPlan && job === last && <p>可引用本次需求继续修改，或展开历史中的「查看计划」找回旧计划。</p>}
              {possible && !pendingPlan && job.kind !== 'edit' && <button className="tool" disabled={disabled}
                onClick={() => send({ kind:isPlan ? 'plan' : 'build', instruction:job.instruction, plan:job.plan ?? undefined, selection:job.selection ?? undefined })}>
                <RotateCcw size={14}/>重新发送</button>}
            </div> : pendingPlan && job === proposal ?
              <PlanCard state={plan} disabled={disabled} conflict={conflict} bringDraft={message.trim() ? bringDraft : undefined}
                replan={instruction => send({ kind:'plan', instruction, selection:job.selection ?? undefined })}
                start={plan => send({ kind:'build', instruction:job.instruction, plan, selection:job.selection ?? undefined })}/> :
              isProposal(job) ? <>
                {job === last && job.baseId !== project.activeId && <p>当前版本已变化，计划已失效，请重新发起。</p>}
                <OldPlan job={job} disabled={disabled || pendingPlan} bring={input => {
                  if (!insert(input)) setIssue('带回后超过 6000 字，请先精简输入内容。')
                }}/>
                {job === proposal && <>
                  {conflict && <p role="alert">已选 {conflict}，请先移除再恢复原计划（{job.selection || '未选元素'}）。</p>}
                  <button className="link" disabled={disabled || !!conflict} onClick={() => plan.update({ dismissed:false })}>恢复计划和补充</button>
                </>}
              </> : <p className="answer">{job.notes}</p>}
            {version && <button className={'version-card' + (current ? ' active' : '')} onClick={() => view(version)}>
              <span><CodeXml size={18}/></span><b>版本 {version.number}</b>
              <small>{current ? '当前版本' : '查看预览'}</small><ArrowUpRight size={15}/>
            </button>}
            {version && current && base && !running && <button className="link compare-base"
              onClick={() => view(base)}>回看 v{base.number}，与当前 v{version.number} 对比</button>}
            {version && current && <button className="check-link" onClick={() => onCheck(version)}>
              <ListChecks size={14}/>{checking ? '正在试用新版本' : reportLabel(version.verification)}
              <span>查看 v{version.number} 检查记录</span>
            </button>}
            {version && current && project.activeId === job.id && job.status === 'complete' && !!ideas?.length &&
              <div className="version-ideas" role="group" aria-label="下一步建议">
                {ideas.map(({ label, instruction }, index) =>
                  <button key={index} type="button" title={instruction} onClick={() => onIdea?.(instruction)}>
                    {label}
                  </button>)}
              </div>}
            {job.kind !== 'edit' && <details className="steps" key={job.status} open={live}>
              <summary>{live ? '查看进度' : '执行记录'}<ChevronDown size={13}/></summary>
              {!live && <p className="job-context">本次参考　{references}</p>}
              {job.events.map(({ stage, at }, i) => <div key={i} className={stage}>
                {live && i === job.events.length - 1 ? <LoaderCircle className="spin" size={13}/> :
                  stage === 'failed' ? <AlertCircle size={13}/> : stage === 'stopped' ? <Square size={12}/> : <Check size={13}/>}
                <span>{stage === 'generating' ? isPlan ? '开始整理计划' : '开始处理构建需求' :
                  stage === 'checking' ? isPlan ? '开始检查计划' : '开始检查输出' :
                  stage === 'complete' && isProposal(job) ? '方案已生成' : stageLabels[stage]}</span>
                <time>+{Math.max(0, (at-job.createdAt)/1000).toFixed(1)}s</time>
              </div>)}
            </details>}
          </div>
        </article>
      })}
    </div>
    <div className="reply">
      {issue && <p className="staged-issue" role="alert">{issue}</p>}
      {staged && !submitted && <div className="staged" aria-label="待发送需求">
        <div>
          <button className="staged-message" aria-label="编辑待发送需求" disabled={disabled}
            onClick={() => { setEditing(staged.instruction); edit.current?.showModal() }}>
            <Pencil size={13}/><span>{staged.instruction}</span>
          </button>
          <button className="icon" title="移除待发送需求" disabled={disabled} onClick={() => updateStaged(null)}><X size={14}/></button>
        </div>
        <div><small>{pendingPlan ? '待发送 · 请先处理计划' : running ? '待发送 · 不会自动发送' : selection ? '请先移除已选元素' :
          staged.after !== active?.id ? '待发送 · 请核对当前版本' : '待发送 · 仅本标签页'}</small>
          {!pendingPlan && !running && <button className="link" disabled={disabled || !!selection} onClick={sendStaged}>
            {active ? '基于 v' + active.number + ' 发送' : '作为首版发送'}
          </button>}
        </div>
        <dialog className="help staged-dialog" ref={edit} aria-label="修改待发送需求">
          <h2>修改待发送需求</h2>
          <textarea aria-label="待发送内容" value={editing} maxLength={MAX_PROMPT} onChange={e => setEditing(e.target.value)}/>
          <p>仅在本标签页暂存。确认发送后才会生成。</p>
          <div className="editor-bar">
            <button className="tool" onClick={() => edit.current?.close()}>取消</button>
            <button className="primary" disabled={!editing.trim() || disabled} onClick={() => {
              const next = editing.trim()
              if (updateStaged(next === staged.instruction ? staged : { ...staged, id:crypto.randomUUID(), instruction:next })) edit.current?.close()
            }}>保存修改</button>
          </div>
        </dialog>
      </div>}
      <div className="reply-panel">
        {(!pendingPlan || conflict) && selection && <div className="selection-chip"><MousePointer2 size={13}/>
          <span title={selection.selector}>已选择 &lt;{selection.tag}&gt;</span>
          <button onClick={clear} aria-label="移除所选元素"><X size={14}/></button></div>}
        <textarea aria-label="继续描述需求" ref={field} maxLength={pendingPlan ? undefined : MAX_PROMPT} value={text}
          readOnly={!!pendingPlan && disabled} placeholder={placeholder}
          onChange={e => compose(e.target.value)} onKeyDown={e => onSaveKey(e, submit)}/>
        <div className="composer-bar">
          {pendingPlan ? <button className="primary plan-add" disabled={!text.trim() || disabled || plan.overflow}
            onClick={submit}>补充到计划</button> : <>
            <ModeMenu value={mode} change={changeMode} disabled={!!running || disabled}/>
            {active && !running && <button title="选取预览元素" className="tool target" disabled={disabled || !!running} onClick={inspect}>
              <MousePointer2 size={15}/><span>选取元素</span></button>}
            {mayStage && !staged && <button className="tool stage-next" disabled={!text.trim() || disabled}
              onClick={stage} title="本轮结束后由你确认发送">加入待发送</button>}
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
    </div>
  </div>
}
