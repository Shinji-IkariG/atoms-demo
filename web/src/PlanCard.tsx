import { useState } from 'react'
import { Hammer, ListChecks } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { recall, remember } from './client.ts'
import './plan.css'

export function outline(job: Job) {
  return job.blueprint ? planText(job.blueprint) : job.notes
}

type Draft = { plan:string, answers:string[], extra:string, dismissed:boolean }

function readDraft(job: Job) {
  return recall<Draft>('proposal-' + job.id, {
    plan:recall('plan-' + job.id, outline(job)), answers:[], extra:'', dismissed:false,
  })
}

export function OldPlan({ job, disabled, bring }: {
  job:Job, disabled:boolean, bring:(input:string) => void,
}) {
  const draft = readDraft(job)
  const answers = job.blueprint?.questions.map((q,i) => {
    const answer = draft.answers[i]?.trim()
    return answer ? q.question + '：' + answer : ''
  }) ?? []
  const text = [draft.plan, ...answers, draft.extra].filter(Boolean).join('\n').trim()
  return <details className="old-plan">
    <summary>查看计划</summary>
    {job.selection && <p>原选元素 · {job.selection}</p>}
    <p>{outline(job)}</p>
    {job.blueprint?.questions.map(q => <p key={q.question}>{q.question}</p>)}
    {(draft.plan !== outline(job) || answers.some(Boolean) || draft.extra) && <>
      <b>本标签页草稿</b>
      <p>{text}</p>
      <button className="link" disabled={disabled || !text} onClick={() => bring(text)}>带回输入框</button>
    </>}
  </details>
}

export function usePlan(job?: Job) {
  const key = 'proposal-' + job?.id
  const [saved, setSaved] = useState<{ key:string, draft:Draft, error:boolean }>()
  const draft = saved?.key === key ? saved.draft : job ? readDraft(job) : {
    plan:'', answers:[], extra:'', dismissed:false,
  }
  function update(change: Partial<Draft>) {
    const next = { ...draft, ...change }
    setSaved({ key, draft:next, error:!remember(key, next) })
  }
  const questions = job?.blueprint?.questions ?? []
  const answers = questions.map((_,i) => draft.answers[i]?.trim() || '')
  const decisions = questions.map((q,i) => q.question + '：' + answers[i])
  const final = [draft.plan.trim(), ...decisions].join('\n')
  const appended = [draft.plan.trimEnd(), draft.extra.trim()].filter(Boolean).join('\n')
  const overflow = [appended.trim(), ...decisions].join('\n').length > MAX_PROMPT
  return { proposal:job, pendingPlan:!!job && !draft.dismissed, draft, update, questions, answers, final, appended, overflow, error:saved?.key === key && saved.error }
}

export function PlanCard({ state, disabled, conflict, start, bringDraft }: {
  conflict?:string, bringDraft?:() => void, state:ReturnType<typeof usePlan>, disabled:boolean, start:(plan:string) => void,
}) {
  const { draft, update, questions, answers, final, overflow, error } = state
  const missing = answers.includes('')
  return <div className="plan-card">
    <h3><ListChecks size={16}/>构建计划<span>可直接编辑</span></h3>
    {state.proposal?.selection && <p>原选元素 · {state.proposal.selection}</p>}
    {conflict && <p role="alert">已选 {conflict}，请先移除或放弃计划。</p>}
    {bringDraft && <div className="plan-actions">
      <span>有未发送的草稿</span>
      <button className="link" disabled={disabled} onClick={bringDraft}>带入草稿</button>
    </div>}
    <textarea aria-label="编辑计划" value={draft.plan} readOnly={disabled}
      onChange={e => update({ plan:e.target.value })}/>
    {state.proposal?.blueprint?.architecture?.ai && <p>确认构建只授权生成应用。以后使用应用内 AI 时，每次发送前都要另行确认。两者分别计入个人 Codex 用量。</p>}
    {questions.map(({ question, choices }, i) => {
      function answer(value:string) {
        const next = [...draft.answers]
        next[i] = value
        update({ answers:next })
      }
      return <fieldset key={question} disabled={disabled}>
        <legend>{question}</legend>
        {choices.map(choice => <button key={choice} aria-pressed={answers[i] === choice}
          onClick={() => answer(choice)}>{choice}</button>)}
        <textarea rows={1} aria-label={'自定义答案 ' + (i+1)} placeholder="选择上方选项或自行填写"
          value={draft.answers[i] ?? ''} onChange={e => answer(e.target.value)}/>
      </fieldset>
    })}
    {error && <p role="alert">暂存失败，请先复制内容再刷新。</p>}
    {overflow ? <p role="alert">计划、答案和补充合计超过 {MAX_PROMPT} 字，请精简。</p>
      : draft.extra.trim() ? <p>请先补充到计划，或清空下方输入。</p>
      : missing ? <p>请回答所有问题后确认。</p> : null}
    <div className="plan-actions">
      <button className="link" disabled={disabled} onClick={() => update({ dismissed:true })}>放弃计划</button>
      <button disabled={!!conflict || !draft.plan.trim() || disabled || overflow || missing || !!draft.extra.trim()}
        className="primary" onClick={() => start(final)}><Hammer size={15}/>确认构建</button>
    </div>
  </div>
}
