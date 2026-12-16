import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ListChecks, X } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { incompleteDesign } from '../../shared/review-notice.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { outline, type usePlan } from './PlanCard.tsx'
import { ProductMap } from './ProductMap.tsx'
import { PlanningNow } from './PlanningNow.tsx'
import { feedbackLabel, revisionRequest, revisionSummary } from './revision.ts'
import './proposal-review.css'

type Props = {
  job: Job, plan: ReturnType<typeof usePlan>, auto: boolean, disabled: boolean,
  error: string, reconnecting: boolean, message: string,
  send: (kind:'build'|'plan', body:string) => Promise<boolean>, stop: () => void, refresh: () => Promise<void>
}

export function ProposalReview({ job, plan, auto, disabled, error, reconnecting, message, send, stop, refresh }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const [submitting, mark] = useState<'plan'|'build'>()
  const [typing, setTyping] = useState<number>()
  const waiting = job.status === 'running'
  const revision = job.kind === 'plan' && revisionSummary(job.instruction)
  const feedback = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const dialog = modal.current!
    if (auto && !plan.draft.dismissed && !dialog.open) dialog.showModal()
    return () => dialog.close()
  }, [auto, waiting])
  const { draft, questions, omitted, update, answers, answered, empty, missing } = plan
  const note = draft.extra.trim()
  const body = [draft.plan.trim(), ...answered, note && feedbackLabel + note].filter(Boolean).join('\n')
  // A revision is another proposal. Never infer decisions for unanswered questions.
  const revised = revisionRequest([body, ...plan.pending].join('\n'))
  const close = () => modal.current?.close()
  const brief = job.blueprint
  const original = outline(job)
  const editing = draft.plan !== original
  const canRevise = editing || !!note || !!answered.length
  const frozen = disabled || !!submitting
  const pending = questions.length - omitted.length - answered.length
  const waitingDraft = message.trim()
  const hasDraft = waitingDraft && ![draft.plan, draft.extra].some(value =>
    ('\n' + value + '\n').includes('\n' + waitingDraft + '\n'))
  const full = body.length > MAX_PROMPT
  function change(index:number, answer:string) {
    const next = [...draft.answers]
    next[index] = answer
    update({ answers:next })
  }
  async function submit(kind:'plan'|'build') {
    const input = kind === 'plan' ? revised : body
    if (frozen || empty || input.length > MAX_PROMPT || (kind === 'plan' ? !canRevise : missing)) return
    mark(kind)
    try { await send(kind, input) }
    finally { mark(undefined) }
  }
  return <>
    <button hidden={draft.dismissed} className="review-open" aria-haspopup="dialog" onClick={() => modal.current?.showModal()}>
      {waiting ? '查看拟定进度' : '查看初步方案'}
    </button>
    <dialog ref={modal} className="proposal-review" aria-label="确认初步方案">
      <header><ListChecks size={21}/><h2>{waiting ? revision ? '正在调整方案' : '一起确定方案' : revision ? '确认调整后的方案' : '确认初步方案'}</h2>
        <button aria-label="收起方案" onClick={close}><X size={18}/></button></header>
      <section className="review-scroll">
        {waiting ? <PlanningNow job={job}/> : <>
          {brief && job.notes.startsWith(incompleteDesign) && <p role="status">{incompleteDesign}</p>}
          {brief && !editing ? <>
            {revision && <details className="review-input"><summary>查看本轮修改意见</summary><p>{revision}</p></details>}
            <h3>首版目标</h3><p>{brief.goal}</p>
            {(brief.architecture?.modules.length ?? 0) >= 3 ? <ProductMap blueprint={brief}/> :
              <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>}
            {!!brief.limits.length && <div className="review-boundary">
              <strong>首版范围</strong>{brief.limits.map((text,i) => <p key={i}>{text}</p>)}
            </div>}
            <p className="review-note">数据保存 · {brief.storage}</p>
            {brief.architecture?.ai && <p className="review-note">应用内 AI 将处理{brief.architecture.ai.input}，用于{brief.architecture.ai.purpose}。每次调用前还会单独确认。</p>}
          </> : <><h3>{editing ? '修改后的方案' : '目标与方案'}</h3><p>{draft.plan}</p></>}
          <details><summary>查看或修改方案全文</summary>
            <textarea aria-label="方案正文" rows={9} value={draft.plan} disabled={frozen}
              onChange={e => update({ plan:e.target.value, scope:undefined })}/>
          </details>
          {!!omitted.length && <p className="review-note">本次已排除 {omitted.length} 组问答，可收起弹窗在对话中恢复。</p>}
          {questions.map((q,i) => omitted.includes(i) ? null :
            <fieldset key={i} tabIndex={-1} data-blank={!answers[i]} disabled={frozen}><legend>{q.question}</legend>
              {q.choices.map(c => <button key={c} aria-pressed={answers[i] === c} onClick={() => change(i,c)}>
                {answers[i] === c && <Check size={14} aria-hidden="true"/>}{c}</button>)}
              <input aria-label={'自定义回答 ' + (i+1)} placeholder="或输入自己的决定"
                onFocus={() => setTyping(i)} onBlur={() => setTyping(undefined)}
                value={typing !== i && q.choices.includes(draft.answers[i] ?? '') ? '' : draft.answers[i] ?? ''}
                onChange={e => change(i,e.target.value)}/>
            </fieldset>)}
          <label>方案反馈<textarea ref={feedback} aria-label="方案反馈" rows={note.length > 40 ? 4 : 2} disabled={frozen} value={draft.extra}
            placeholder="写下想改的地方，可以先看新方案，也可带着意见直接批准。"
            onChange={e => update({ extra:e.target.value })}/></label>
          {hasDraft && <details><summary>对话里还有草稿，未包含在本次反馈中</summary>
            <p>{waitingDraft}</p>
            <button disabled={frozen} onClick={() => update({ extra:[draft.extra.trimEnd(),waitingDraft].filter(Boolean).join('\n') })}>复制到反馈</button>
          </details>}
          {empty ? <p role="alert">请先保留至少一项内容或填写方案正文。</p> :
            full ? <p role="alert">方案与反馈超过 {MAX_PROMPT} 字，请精简后继续。</p> :
            canRevise && revised.length > MAX_PROMPT && <p role="alert">重拟请求超过 {MAX_PROMPT} 字，请精简后再重拟。</p>}
          {plan.error && <p role="alert">此标签页无法自动保存方案，请在离开前复制文字。</p>}
          {!empty && <details><summary>查看将要发送的内容 · {body.length} / {MAX_PROMPT}</summary><p>{body}</p></details>}
          {plan.pending.map(q => <p className="review-note" key={q}>{q}</p>)}
          <p className="review-note">重拟会请求一份新方案。批准后按当前内容构建，两种操作都会使用个人 Codex 额度。</p>
        </>}
      </section>
      <div className="review-status" aria-live="polite">
        {error && <p role="alert">{error} <button disabled={frozen} onClick={() => void refresh()}>同步最新状态</button></p>}
        {waiting && reconnecting && !error && <p>正在重新连接以同步任务，请勿重复发送。</p>}
        {!waiting && missing && <button type="button" className="review-jump" onClick={() => {
          const field = modal.current?.querySelector<HTMLFieldSetElement>('fieldset[data-blank=true]')
          field?.focus({ preventScroll:true })
          field?.scrollIntoView({ block:'center', behavior:'instant' })
        }}>还有 {pending} 个问题需要你决定　去回答 ↓</button>}
        {submitting && <p>{submitting === 'build' ? '正在提交已批准的方案…' : '正在提交修改意见…'}</p>}
      </div>
      <footer key={waiting ? 'waiting' : 'decide'}>{waiting ? <>
        <button disabled={frozen} onClick={stop}>停止拟定</button><button onClick={close}>先看对话</button>
      </> : <>
        <button onClick={close}>稍后</button>
        {canRevise ? <button disabled={frozen || empty || revised.length > MAX_PROMPT}
          onClick={() => void submit('plan')}>按反馈重拟</button> :
          <button disabled={frozen} onClick={() => {
            feedback.current?.focus({ preventScroll:true })
            feedback.current?.scrollIntoView({ block:'center' })
          }}>提意见</button>}
        <button className="review-go" disabled={frozen || empty || missing || full}
          onClick={() => void submit('build')}>批准并构建</button>
      </>}</footer>
    </dialog>
  </>
}
