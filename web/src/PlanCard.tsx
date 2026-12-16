import { useRef, useState } from 'react'
import { Hammer, ListChecks } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { recall, remember } from './client.ts'
import './plan.css'

export function outline(job: Job) {
  return job.blueprint ? planText(job.blueprint) : job.notes
}

type Item = { value:string, included:boolean }
type Scope = { steps:Item[], checks:Item[] }
type Draft = { scope?:Scope, plan:string, answers:string[], extra:string, dismissed:boolean }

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
  const dialog = useRef<HTMLDialogElement>(null)
  const fields = useRef<(HTMLFieldSetElement | null)[]>([])
  const first = answers.indexOf('')
  const missing = first >= 0
  const brief = state.proposal?.blueprint
  const original = state.proposal ? outline(state.proposal) : ''
  const item = (value:string) => ({ value, included:true })
  const scope = draft.scope ?? { steps:brief?.steps.map(item) ?? [], checks:brief?.checks.map(item) ?? [] }
  function renderScope(rows:Scope) {
    const selected = (items:Item[]) => items.filter(row => row.included && row.value.trim()).map(row => row.value.trim())
    return brief ? planText({ ...brief, steps:selected(rows.steps), checks:selected(rows.checks) }) : ''
  }
  // Only replace a known structured prefix. Appended user text is independent.
  const prefix = renderScope(scope)
  const structured = brief && (draft.plan === prefix || draft.plan.startsWith(prefix + '\n'))
  function changeRow(group:keyof Scope, index:number, patch:Partial<Item>) {
    if (!structured) return
    const next = { ...scope, [group]:scope[group].map((row,i) => i === index ? { ...row, ...patch } : row) }
    update({ scope:next, plan:renderScope(next) + draft.plan.slice(prefix.length) })
  }
  function edit(plan:string) {
    update({ plan, scope:undefined })
  }
  function locate() {
    const field = fields.current[first]
    field?.focus({ preventScroll:true })
    field?.scrollIntoView({ block:'center' })
  }
  return <div className="plan-card">
    <h3><ListChecks size={16}/>构建计划<span>可直接编辑</span></h3>
    {state.proposal?.selection && <p>原选元素 · {state.proposal.selection}</p>}
    {conflict && <p role="alert">已选 {conflict}，请先移除或放弃计划。</p>}
    {bringDraft && <div className="plan-actions">
      <span>有未发送的草稿</span>
      <button className="link" disabled={disabled} onClick={bringDraft}>带入草稿</button>
    </div>}
    {structured && <>
      <p><strong>{brief.goal}</strong></p>
      <p>数据保存 · {brief.storage}</p>
      {brief.architecture && <p>{brief.architecture.ai
        ? '按新输入生成 · ' + brief.architecture.ai.purpose + '（发送：' + brief.architecture.ai.input + '，返回：' + brief.architecture.ai.output + '）'
        : '按本地规则处理，无需每次生成。'}</p>}
    </>}
    {!!questions.length && <div className="plan-actions">
      <strong>关键规则 · {answers.filter(Boolean).length}/{questions.length}</strong>
      {missing && <button className="link" onClick={locate}>去回答第 {first+1} 题</button>}
    </div>}
    {questions.map(({ question, choices }, i) => {
      function answer(value:string) {
        const next = [...draft.answers]
        next[i] = value
        update({ answers:next })
      }
      return <fieldset key={question} tabIndex={-1} ref={el => { fields.current[i] = el }} disabled={disabled}>
        <legend>{i+1}. {question}</legend>
        {choices.map(choice => <button key={choice} aria-pressed={answers[i] === choice}
          onClick={() => answer(choice)}>{choice}</button>)}
        <textarea rows={1} aria-label={'自定义答案 ' + (i+1)} placeholder="选择上方选项或自行填写"
          value={draft.answers[i] ?? ''} onChange={e => answer(e.target.value)}/>
      </fieldset>
    })}
    {structured && <div className="plan-scope">
      <p>勾选要保留的内容，可逐条改写。直接改写正文后，请在正文中继续调整范围。</p>
      {(['steps','checks'] as const).map(group => {
        const label = group === 'steps' ? '执行步骤' : '验收步骤'
        return <fieldset key={group} disabled={disabled}>
          <legend>{label}</legend>
          {scope[group].map(({ value, included }, i) => <div className="plan-row" key={i}>
            <input type="checkbox" aria-label={'保留' + label + (i+1)} checked={included}
              onChange={e => changeRow(group,i,{ included:e.target.checked })}/>
            <textarea rows={1} disabled={!included} aria-label={label + (i+1)} value={value}
              onChange={e => changeRow(group,i,{ value:e.target.value })}/>
          </div>)}
        </fieldset>
      })}
    </div>}
    <div className="plan-actions">
      <strong>最终正文</strong>
      <button className="link" onClick={() => dialog.current?.showModal()}>大屏编辑</button>
      {draft.plan !== original && <button className="link" disabled={disabled} onClick={() => {
        if (window.confirm('恢复将替换当前正文，包括已合入的补充和逐条修改。答案和未合入的补充会保留。确定恢复？')) edit(original)
      }}>恢复原计划</button>}
    </div>
    <textarea aria-label="编辑计划" value={draft.plan} readOnly={disabled}
      onChange={e => edit(e.target.value)}/>
    <dialog className="plan-dialog" ref={dialog} aria-label="大屏编辑">
      <div className="plan-actions"><strong>最终正文</strong>
        <button className="link" onClick={() => dialog.current?.close()}>完成编辑</button>
      </div>
      <textarea aria-label="大屏正文" value={draft.plan} readOnly={disabled} onChange={e => edit(e.target.value)}/>
      <span>{final.length} / {MAX_PROMPT} · 含问答，修改同步到本标签页草稿</span>
    </dialog>
    {state.proposal?.blueprint?.architecture && <p>确认构建只授权生成应用。如果成品需要使用应用内 AI，每次使用前都会另行确认。两者分别计入个人 Codex 用量。</p>}
    {!missing && draft.plan.trim() && !draft.extra.trim() && <details className="plan-review">
      <summary>核对提交内容 · {final.length} / {MAX_PROMPT}</summary>
      <p>{final}</p>
    </details>}
    {error && <p role="alert">暂存失败，请先复制内容再刷新。</p>}
    {overflow ? <p role="alert">计划、答案和补充合计超过 {MAX_PROMPT} 字，请精简。</p>
      : draft.extra.trim() ? <p>请先补充到计划，或清空下方输入。</p>
      : missing ? <button className="link" onClick={locate}>请回答所有问题后确认。前往第 {first+1} 题</button> : null}
    <div className="plan-actions">
      <button className="link" disabled={disabled} onClick={() => update({ dismissed:true })}>放弃计划</button>
      <button disabled={!!conflict || !draft.plan.trim() || disabled || overflow || missing || !!draft.extra.trim()}
        className="primary" onClick={() => start(final)}><Hammer size={15}/>确认构建</button>
    </div>
  </div>
}
