import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  AlertCircle, ArrowUp, ArrowUpRight, Check, ChevronDown, CodeXml, FileText, Hammer,
  ListChecks, LoaderCircle, MousePointer2, RotateCcw, Square, X,
} from 'lucide-react'
import type { Job, Mode, StartJob, VersionInfo, Workspace } from '../../shared/contracts.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import type { Selection } from './Preview.tsx'
import { reportLabel } from './CheckPanel.tsx'
import { ModeMenu } from './ModeMenu.tsx'
import { recall, remember } from './client.ts'
import { onSaveKey, saveKey } from './ui.ts'

const clock = new Intl.DateTimeFormat('zh-CN', { hour:'2-digit', minute:'2-digit', hour12:false })
const stageLabels = {
  accepted: '已接收需求', generating: 'Codex 正在生成', checking: '检查输出',
  complete: '已完成', failed: '生成未完成', stopped: '已停止',
}
export function stageLabel(job: Job) {
  const stage = job.events.at(-1)?.stage ?? 'accepted'
  if (stage === 'generating') return job.kind === 'plan' ? '正在整理计划' : '正在编写应用'
  if (stage === 'checking') return job.kind === 'plan' ? '正在检查方案' : '正在检查代码'
  return stageLabels[stage]
}
function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span>{Math.max(0, Math.floor((now - start)/1000))} 秒</span>
}
function Plan({ job, start, disabled }: {
  job: Job, start: (plan: string) => void, disabled: boolean
}) {
  const key = 'plan-' + job.id
  const [plan, setPlan] = useState(() => recall(key, job.notes))
  return <div className="plan-card">
    <h3><ListChecks size={16}/>构建计划<span>可直接编辑</span></h3>
    <textarea aria-label="编辑计划" maxLength={MAX_PROMPT} value={plan} readOnly={disabled}
      onChange={e => {
        setPlan(e.target.value); remember(key, e.target.value)
        const panel = e.currentTarget.closest('.plan-card')
        requestAnimationFrame(() => panel?.scrollIntoView({block:'nearest'}))
      }}/>
    <button disabled={!plan.trim() || disabled} className="primary" onClick={() => start(plan.trim())}>
      <Hammer size={15}/>确认构建
    </button>
  </div>
}
export type Instruction = Pick<StartJob, 'kind' | 'instruction' | 'plan' | 'selection'>
type Props = {
  workspace: Workspace, disabled: boolean, selection: Selection | null, clear: () => void,
  send: (input: Instruction, fromComposer?: boolean) => Promise<boolean>, stop: () => void, view: (version: VersionInfo) => void,
  inspect: () => void, open: boolean, checking:boolean, onCheck: (version: VersionInfo) => void,
  acknowledged:Job | null, composer:React.Ref<{ suggest: (text:string) => boolean }>,
}
export function Chat({ workspace, disabled, selection, clear, send, stop, view, inspect, open, composer, onCheck, checking, acknowledged }: Props) {
  const { project, jobs, versions, active } = workspace
  const running = jobs.find(job => job.status === 'running')
  const modeKey = 'mode-' + project.id
  const [mode, setMode] = useState<Mode>(() => recall<Mode>(modeKey, 'build') === 'plan' ? 'plan' : 'build')
  function changeMode(next: Mode) { setMode(next); remember(modeKey, next) }
  const key = 'message-' + project.id
  const [text, setText] = useState(() => recall(key, ''))
  const field = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const last = jobs.at(-1)
  function type(next: string) { setText(next); remember(key, next || null) }
  useEffect(() => {
    if (!acknowledged) return
    if (field.current?.value.trim() === acknowledged.instruction) { type(''); changeMode('build') }
    clear()
  }, [acknowledged?.id])
  useImperativeHandle(composer, () => ({
    suggest(input) {
      if (text.includes(input)) {
        requestAnimationFrame(() => field.current?.focus())
        return true
      }
      const next = [text.trimEnd(), input].filter(Boolean).join('\n\n')
      if (next.length > MAX_PROMPT) return false
      type(next)
      changeMode('build')
      requestAnimationFrame(() => field.current?.focus())
      return true
    },
  }))
  useEffect(() => {
    const box = scroll.current
    if (box && open) box.scrollTop = box.scrollHeight
  }, [last?.id, last?.status, open])
  useEffect(() => {
    if (selection) field.current?.focus({ preventScroll:true })
  }, [selection])
  async function submit() {
    if (!text.trim() || disabled || running) return
    const sentText = text
    const ok = await send({ kind: mode, instruction:text.trim(), selection:selection?.selector }, true)
    if (ok && field.current?.value === sentText) { type(''); changeMode('build') }
  }
  return <div className="conversation">
    <div ref={scroll} className="thread" aria-label="项目对话">
      {jobs.map(job => {
        const version = versions.find(v => v.id === job.id)
        const live = job.status === 'running'
        const failed = job.status === 'failed'
        const current = active?.id === job.id
        const isPlan = job.kind === 'plan'
        const possible = job.baseId === project.activeId && !running
        return <article className="turn" key={job.id}>
          <div className="request">
            {job.selection && <span className="ref"><MousePointer2 size={13}/>已选元素</span>}
            {job.plan ? <details><summary><FileText size={14}/>按计划构建<ChevronDown size={13}/></summary><p>{job.plan}</p></details>
              : <p>{job.instruction}</p>}
          </div>
          <div className="agent">
            <div className="agent-name">
              <span className="agent-logo">{job.kind === 'edit' ? <CodeXml size={15}/> : <img src="/mark.svg" alt="" width="20" height="20"/>}</span>
              <b>{job.kind === 'edit' ? '代码编辑' : 'Codex'}</b>
              <time dateTime={new Date(job.createdAt).toISOString()}>{clock.format(job.createdAt)}</time>
            </div>
            {live ? <div className="job-live" role="status">
              <LoaderCircle size={16} className="spin"/>{stageLabel(job)}<Elapsed start={job.createdAt}/>
            </div> : failed || job.status === 'stopped' ? <div className={failed ? 'job-issue' : 'job-stop'}>
              <p>{failed && <AlertCircle size={15}/>}{job.notes}</p>
              {possible && job.kind !== 'edit' && <button className="tool" disabled={disabled}
                onClick={() => send({ kind:isPlan ? 'plan' : 'build', instruction:job.instruction, plan:job.plan ?? undefined, selection:job.selection ?? undefined })}>
                <RotateCcw size={14}/>重新发送</button>}
            </div> : isPlan && job.id === last?.id && possible ?
              <Plan job={job} disabled={disabled} start={plan => send({ kind:'build', instruction:job.instruction, plan, selection:job.selection ?? undefined })}/> :
              isPlan ? <details className="old-plan"><summary>查看计划<ChevronDown size={14}/></summary><p>{job.notes}</p></details>
                : <p className="answer">{job.notes}</p>}
            {version && <button className={'version-card' + (current ? ' active' : '')} onClick={() => view(version)}>
              <span><CodeXml size={18}/></span><b>版本 {version.number}</b>
              <small>{current ? '当前版本' : '查看预览'}</small><ArrowUpRight size={15}/>
            </button>}
            {version && current && <button className="check-link" onClick={() => onCheck(version)}>
              <ListChecks size={14}/>{checking ? '正在试用新版本' : reportLabel(version.verification)}
              <span>查看 v{version.number} 检查记录</span>
            </button>}
            {job.kind !== 'edit' && <details className="steps">
              <summary>{live ? '查看进度' : '执行记录'}<ChevronDown size={13}/></summary>
              {job.events.map(({ stage, at }, i) => <div key={i}>
                <Check size={13}/><span>{stage === 'generating' ? '已开始生成' : stageLabels[stage]}</span>
                <time>+{Math.max(0, (at-job.createdAt)/1000).toFixed(1)}s</time>
              </div>)}
            </details>}
          </div>
        </article>
      })}
    </div>
    <div className="reply">
      <div className="reply-panel">
        {selection && <div className="selection-chip"><MousePointer2 size={13}/>
          <span title={selection.selector}>已选择 &lt;{selection.tag}&gt;</span>
          <button onClick={clear} aria-label="移除所选元素"><X size={14}/></button></div>}
        <textarea aria-label="继续描述需求" ref={field} maxLength={MAX_PROMPT} value={text}
          placeholder={selection ? '想怎样修改这个元素？' : active ? '告诉我下一步想改什么…' : '继续补充你的需求…'}
          onChange={e => type(e.target.value)} onKeyDown={e => onSaveKey(e, submit)}/>
        <div className="composer-bar">
          <ModeMenu value={mode} change={changeMode} disabled={!!running || disabled}/>
          {active && <button title="选取预览元素" className="tool target" disabled={disabled || !!running} onClick={inspect}>
            <MousePointer2 size={15}/><span>选取元素</span></button>}
          {running ? <button className="stop" onClick={stop}><Square size={12} fill="currentColor"/>停止</button>
            : <button className="send" title={'发送 (' + saveKey + ' + Enter)'} aria-label="发送" disabled={!text.trim() || disabled}
              onClick={submit}><ArrowUp size={19}/></button>}
        </div>
      </div>
      <div className="reply-meta">
        {running ? '任务在服务器运行，刷新后可继续查看' : text.length > MAX_PROMPT - 500 ? text.length + ' / ' + MAX_PROMPT :
          <>{saveKey} + Enter 发送　·　Enter 换行</>}
      </div>
    </div>
  </div>
}
