import { useLayoutEffect, useRef } from 'react'
import { ListChecks, X } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { outline, type usePlan } from './PlanCard.tsx'
import { PlanningNow } from './PlanningNow.tsx'
import './proposal-review.css'

export function ProposalReview({ job, plan, auto, disabled, error, send, stop }: {
  job:Job, plan:ReturnType<typeof usePlan>, auto:boolean, disabled:boolean, error:string,
  send:(kind:'build'|'plan', body:string)=>Promise<boolean>, stop:()=>void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const waiting = job.status === 'running'
  useLayoutEffect(() => {
    const dialog = modal.current!
    if (auto && !dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [auto, waiting])
  const { draft, questions, omitted, update } = plan
  const answers = questions.map((q,i) => draft.answers[i] ?? q.choices[0] ?? '')
  const decisions = questions.flatMap((q,i) => omitted.includes(i) ? [] : [q.question + '：' + (answers[i] ?? '').trim()])
  const body = [draft.plan.trim(), ...decisions, draft.extra.trim() && '请优先采纳我的反馈：' + draft.extra.trim()].filter(Boolean).join('\n')
  const revised = '根据以下方案和我的反馈重新拟定方案，保留原目标。\n' + body
  const invalid = !draft.plan.trim() || answers.some((a,i) => !omitted.includes(i) && !a.trim())
  const change = (index:number, answer:string) => update({ answers:answers.map((v,i) => i === index ? answer : v) })
  const close = () => modal.current?.close()
  const brief = job.blueprint
  return <>
    <button className="review-open" onClick={() => modal.current?.showModal()}>{waiting ? '查看拟定进度' : '查看初步方案'}</button>
    <dialog ref={modal} className="proposal-review" aria-label="确认初步方案">
      <header><ListChecks size={21}/><h2>{waiting ? '一起确定方案' : '确认初步方案'}</h2>
        <button aria-label="收起方案" onClick={close}><X size={18}/></button></header>
      <section className="review-scroll">
        {waiting ? <PlanningNow job={job}/> : <>
          {brief && draft.plan === outline(job) ? <>
            <h3>目标</h3><p>{brief.goal}</p>
            <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>
            {brief.architecture?.ai && <p>应用内 AI 将处理 {brief.architecture.ai.input}，用于{brief.architecture.ai.purpose}。</p>}
          </> : <><h3>目标与方案</h3><p>{draft.plan}</p></>}
          <details><summary>查看或修改方案全文</summary>
            <textarea aria-label="方案正文" rows={9} value={draft.plan} disabled={disabled}
              onChange={e => update({ plan:e.target.value, scope:undefined })}/>
          </details>
          {decisions.length > 0 && <p className="review-note">默认选择首项建议，可改选或直接填写答案。</p>}
          {questions.map((q,i) => omitted.includes(i) ? null :
            <fieldset key={i} disabled={disabled}><legend>{q.question}</legend>
              {q.choices.map(c => <button key={c} aria-pressed={answers[i] === c} onClick={() => change(i,c)}>{c}</button>)}
              <input aria-label={'自定义回答 ' + (i+1)} placeholder="或输入自己的决定" value={q.choices.includes(answers[i] ?? '') ? '' : answers[i] ?? ''} onChange={e => change(i,e.target.value)}/>
            </fieldset>)}
          <label>方案反馈<textarea aria-label="方案反馈" rows={2} disabled={disabled} value={draft.extra}
            placeholder="可选，写下希望调整的内容。批准时会一起交给开发。"
            onChange={e => update({ extra:e.target.value })}/></label>
          {invalid && <p role="alert">请先补全方案和问题答案。</p>}
          {body.length > MAX_PROMPT && <p role="alert">方案与反馈超过 {MAX_PROMPT} 字，请精简后继续。</p>}
          {plan.error && <p role="alert">此标签页无法自动保存方案草稿。</p>}
        </>}
        {error && <p role="alert">{error}</p>}
      </section>
      <footer>{waiting ? <>
        <button disabled={disabled} onClick={stop}>停止拟定</button><button onClick={close}>先看对话</button>
      </> : <>
        <button onClick={close}>稍后</button>
        <button disabled={disabled || invalid || !draft.extra.trim() || revised.length > MAX_PROMPT}
          onClick={() => void send('plan', revised)}>按反馈重拟</button>
        <button className="review-go" disabled={disabled || invalid || body.length > MAX_PROMPT}
          onClick={() => void send('build', body)}>批准并构建</button>
      </>}</footer>
    </dialog>
  </>
}
