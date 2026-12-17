import { recall, remember } from './client.ts'
import { ManualOnly } from './ManualOnly.tsx'
import { GenerationContext } from './GenerationContext.ts'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, Check, ListChecks, X } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { incompleteDesign } from '../../shared/review-notice.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { outline, type usePlan } from './PlanCard.tsx'
import { ProductMap } from './ProductMap.tsx'
import { PlanningNow } from './PlanningNow.tsx'
import { feedbackLabel, mergePriorFeedback, revisionRequest, revisionSummary } from './revision.ts'
import './proposal-review.css'

const manualFeedback = '关闭应用内 AI，改为手动输入'

// useWorkspace stages the request ID synchronously before awaiting the API.
// If this tab cannot identify the submission, keep the summary read-only.
function rememberFeedback(proposalId:string, instruction:string, text:string) {
  const project = location.pathname.split('/')[2]
  const pending = recall<{ id:string, hash:string } | null>('pending-' + project, null)
  if (!pending?.id) return
  try {
    const request = JSON.parse(pending.hash)
    if (request?.proposalId === proposalId && request.instruction === instruction) {
      remember('review-feedback-' + pending.id, text)
    }
  } catch { /* A malformed draft must not interrupt submission. */ }
}

type Props = {
  job: Job, plan: ReturnType<typeof usePlan>, auto: boolean, disabled: boolean,
  accessNotice: React.ReactNode, error: string, reconnecting: boolean, message: string,
  send: (kind:'build'|'plan', body:string) => Promise<boolean>, stop: () => void, refresh: () => Promise<void>
}

export function ProposalReview({ accessNotice, job, plan, auto, disabled, error, reconnecting, message, send, stop, refresh }: Props) {
  const mode = useContext(GenerationContext)
  const unavailable = mode === 'unavailable'
  const modal = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const source = useRef<HTMLTextAreaElement>(null)
  const emptyHint = useRef<HTMLParagraphElement>(null)
  const emptyId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const feedback = useRef<HTMLTextAreaElement>(null)
  const [submitting, mark] = useState<'plan'|'build'>()
  const [typing, setTyping] = useState<number>()
  const waiting = job.status === 'running'
  const revision = job.kind === 'plan' && revisionSummary(job.instruction)
  // The display summary can include unanswered questions and the manual-only note.
  // Only offer feedback captured separately for this exact request in this tab.
  const [prior] = useState(() => {
    const text = recall<string>('review-feedback-' + job.id, '')
    return revision && typeof text === 'string' && job.instruction.includes('\n' + feedbackLabel + text) ? text : ''
  })
  const { draft, questions, omitted, update, answers, answered, empty, missing, final:body, overflow:full } = plan
  const open = () => {
    modal.current?.showModal()
    heading.current?.focus({ preventScroll:true })
  }
  function close() {
    modal.current?.close()
    trigger.current?.focus()
  }
  // The editor keys this component by job. A result should not take focus back
  // from someone who deliberately returned to chat while this job was running.
  useLayoutEffect(() => {
    const dialog = modal.current!
    if (auto && !draft.dismissed && !dialog.open) open()
    return () => dialog.close()
  }, [auto])
  useLayoutEffect(() => {
    if (modal.current?.open) heading.current?.focus({ preventScroll:true })
  }, [waiting])

  useLayoutEffect(() => {
    if (empty && source.current === document.activeElement) {
      emptyHint.current?.scrollIntoView({ block:'nearest' })
    }
  }, [empty])

  const brief = job.blueprint
  const needsRevision = unavailable && !!brief?.architecture?.ai
  const editing = draft.plan !== outline(job)
  const canRevise = draft.manualOnly || editing || !!draft.extra.trim() || !!answered.length
  // A revision is another proposal. Never infer decisions for unanswered questions.
  const revised = revisionRequest([body, ...plan.pending].join('\n'))
  const frozen = disabled || !!submitting
  const total = questions.length - omitted.length
  const pending = total - answered.length
  const waitingDraft = message.trim()
  function containsLines(value:string, text:string) {
    return ('\n' + value + '\n').includes('\n' + text + '\n')
  }
  const hasDraft = waitingDraft && ![draft.plan, draft.extra].some(value => containsLines(value, waitingDraft))
  function change(index:number, answer:string) {
    const next = [...draft.answers]
    next[index] = answer
    update({ answers:next })
  }
  async function submit(kind:'plan'|'build') {
    const input = kind === 'plan' ? revised : body
    if (frozen || empty || input.length > MAX_PROMPT || (kind === 'plan' ? !canRevise : missing || needsRevision)) return
    mark(kind)
    try {
      const result = send(kind, input)
      if (kind === 'plan' && draft.extra.trim()) rememberFeedback(job.id, input, draft.extra.trim())
      await result
    }
    finally { mark(undefined) }
  }
  function goTo(element:HTMLElement | null | undefined) {
    element?.focus({ preventScroll:true })
    // A full group can exceed the scroll area. Always land on the question.
    element?.scrollIntoView({ block:element instanceof HTMLFieldSetElement ? 'start' : 'center', behavior:'instant' })
  }
  return <>
    <button ref={trigger} hidden={draft.dismissed} className="review-open" aria-haspopup="dialog" onClick={open}>
      {waiting ? '查看拟定进度' : '查看初步方案'}
    </button>
    <dialog ref={modal} className="proposal-review" data-split={!waiting && total > 0} aria-label="确认初步方案">
      <header><ListChecks size={21} aria-hidden="true"/>
        <h2 ref={heading} tabIndex={-1}>{waiting ? revision ? '正在调整方案' : '一起确定方案' : revision ? '确认调整后的方案' : '确认初步方案'}</h2>
        <button aria-label="收起方案" onClick={close}><X size={18}/></button>
      </header>
      <section className="review-scroll" key={waiting ? 'progress' : 'review'}>
        {waiting ? <PlanningNow job={job} reconnecting={reconnecting}/> : <>
          {brief && job.notes.startsWith(incompleteDesign) && <p className="review-warning" role="status">{incompleteDesign}</p>}
          <div className="review-layout">
            <div className="review-outline">
              {revision && <details className="review-input"><summary>查看本轮修改意见</summary><p>{revision}</p>
                {prior && <button type="button" disabled={frozen || containsLines(draft.extra, prior)}
                  onClick={() => {
                    update({ extra:mergePriorFeedback(draft.extra, prior) })
                    goTo(feedback.current)
                  }}>沿用上轮反馈</button>}
              </details>}
              {empty && <p role="alert" id={emptyId} ref={emptyHint}>请先保留至少一项内容或填写方案正文。</p>}
              <details className="review-source">
                <summary>
                  <span>{editing ? '修改后的方案' : brief ? '首版目标' : '目标与方案'}</span>
                  <span>查看或修改方案全文</span><span>收起全文</span>
                </summary>
                <textarea ref={source} aria-invalid={empty} aria-describedby={empty ? emptyId : undefined}
                  aria-label="方案正文" rows={9} value={draft.plan} disabled={frozen}
                  onChange={e => update({ plan:e.target.value, scope:undefined })}/>
              </details>
              <div className="review-description">
                {brief && !editing ? <>
                  <p className="review-goal">{brief.goal}</p>
                  {(brief.architecture?.modules.length ?? 0) >= 3 ? <ProductMap blueprint={brief}/> :
                    <ol>{brief.steps.map((step,i) => <li key={i}>{step}</li>)}</ol>}
                  <details className="review-boundary">
                    <summary>首版范围与数据保存{brief.limits.length > 0 && ' · ' + brief.limits.length + ' 项限制'}</summary>
                    {brief.limits.length > 0 && <ul>{brief.limits.map((text,i) => <li key={i}>{text}</li>)}</ul>}
                    <p>数据保存 · {brief.storage}</p>
                  </details>
                  {!unavailable && !draft.manualOnly && brief.architecture?.ai && <p className="review-note">应用内 AI 将处理{brief.architecture.ai.input}，用于{brief.architecture.ai.purpose}。每次调用前还会单独确认。</p>}
                </> : <p>{draft.plan}</p>}
              </div>
              {!!omitted.length && <p className="review-note">本次已排除 {omitted.length} 组问答，可收起弹窗在对话中恢复。</p>}
            </div>
            <div className="review-decisions">
              {total > 0 && <div className="review-count"><h3>关键选择</h3>
                <span>已答 {answered.length} / {total}</span>
              </div>}
              {questions.map((q,i) => omitted.includes(i) ? null :
                <fieldset key={i} tabIndex={-1} data-blank={!answers[i]} disabled={frozen}><legend>{q.question}</legend>
                  {q.choices.map(c => <button key={c} aria-pressed={answers[i] === c} onClick={() => change(i,answers[i] === c ? '' : c)}>
                    <span aria-hidden="true">{answers[i] === c && <Check size={13}/>}</span>{c}</button>)}
                  <input aria-label={'自定义回答 ' + (i+1)} placeholder="或输入自己的决定"
                    onBlur={() => setTyping(undefined)}
                    value={typing !== i && q.choices.includes(draft.answers[i] ?? '') ? '' : draft.answers[i] ?? ''}
                    onChange={e => { setTyping(i); change(i,e.target.value) }}/>
                </fieldset>)}
              <label>方案反馈<textarea ref={feedback} aria-label="方案反馈" rows={2} disabled={frozen} value={draft.extra}
                placeholder={needsRevision ? "写下修改意见，再按反馈重拟。" : "写下修改意见，可以先看新方案，也可以带着意见直接批准。"}
                onChange={e => update({ extra:e.target.value })}/></label>
              {needsRevision && <button type="button" disabled={frozen || draft.extra.includes(manualFeedback)}
                onClick={() => {
                  update({ extra:[draft.extra, manualFeedback].filter(Boolean).join('\n') })
                  goTo(feedback.current)
                }}>填入手动输入建议</button>}
              {hasDraft && <details><summary>对话里还有草稿，未包含在本次反馈中</summary>
                <p>{waitingDraft}</p>
                <button disabled={frozen} onClick={() => update({ extra:[draft.extra.trimEnd(),waitingDraft].filter(Boolean).join('\n') })}>复制到反馈</button>
              </details>}
              <ManualOnly checked={draft.manualOnly} disabled={frozen} update={update}/>
              {!empty && (full ? <p role="alert">方案与反馈超过 {MAX_PROMPT} 字，请精简后继续。</p> :
                canRevise && revised.length > MAX_PROMPT && <p role="alert">重拟请求超过 {MAX_PROMPT} 字，请精简后再重拟。</p>)}
              {plan.error && <p role="alert">此标签页无法自动保存方案，请在离开前复制文字。</p>}
              {!empty && <details><summary>查看将要发送的内容 · {body.length} / {MAX_PROMPT}</summary><p>{body}</p></details>}
              {plan.pending.map(q => <p className="review-note" key={q}>{q}</p>)}
            </div>
          </div>
        </>}
      </section>
      <div className="review-status" aria-live="polite">
        {!waiting && needsRevision && <p role="alert">
          <strong>原方案依赖应用内 AI，当前无法调用。</strong>请在「方案反馈」中说明如何调整，再点「按反馈重拟」。
        </p>}
        {accessNotice || (error && <p role="alert">{error} <button disabled={frozen} onClick={() => void refresh()}>同步最新状态</button></p>)}
        {waiting && reconnecting && !error && <p>正在重新连接以同步任务，请勿重复发送。</p>}
        {submitting && <p>{submitting === 'build' ? '正在提交已批准的方案…' : '正在提交修改意见…'}</p>}
      </div>
      <footer key={waiting ? 'waiting' : 'decide'}>{waiting ? <>
        <button disabled={frozen} onClick={stop}>停止拟定</button><button onClick={close}>先看对话</button>
      </> : <>
        <div className="review-guidance">
          {(total > 0 || mode === 'local') && <div className="review-shortcuts">
            {missing ? <button type="button" className="review-jump" onClick={() =>
              goTo(modal.current?.querySelector<HTMLFieldSetElement>('fieldset[data-blank=true]'))}>
              待答 {pending} 题 <ArrowDown size={14} aria-hidden="true"/>
            </button> : total > 0 && <span className="review-complete"><Check size={15} aria-hidden="true"/>已答 {total} 题</span>}
            {mode === 'local' && <button type="button" className="review-jump" disabled={frozen}
              onClick={() => goTo(modal.current?.querySelector<HTMLInputElement>('.manual-only input'))}>
              本地选项 <ArrowDown size={14} aria-hidden="true"/>
            </button>}
          </div>}
          <span>{unavailable ? '重拟和构建可能产生模型调用费用' : draft.manualOnly ? '本轮关闭应用内 AI · 重拟和构建仍用 Codex 额度' : '重拟和构建均使用个人 Codex 额度'}</span>
          {unavailable && !brief?.architecture?.ai && <span>成品当前无法调用应用内 AI</span>}
        </div>
        <button className="review-later" onClick={close}>稍后</button>
        {canRevise ? <button disabled={frozen || empty || revised.length > MAX_PROMPT}
          onClick={() => void submit('plan')}>按反馈重拟</button> :
          <button disabled={frozen} onClick={() => goTo(feedback.current)}>提意见</button>}
        <button className="review-go" disabled={frozen || empty || missing || needsRevision || full}
          onClick={() => void submit('build')}>批准并构建</button>
      </>}</footer>
    </dialog>
  </>
}
