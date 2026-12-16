import { ManualOnly } from './ManualOnly.tsx'
import { manualOnlyNote } from '../../shared/manual-only.ts'
import { GenerationContext } from './GenerationContext.ts'
import { useContext, useRef, useState } from 'react'
import { Hammer, ListChecks } from 'lucide-react'
import type { Job } from '../../shared/contracts.ts'
import { planText } from '../../shared/intent-view.ts'
import { incompleteDesign } from '../../shared/review-notice.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { recall, remember } from './client.ts'
import { feedbackLabel, revisionRequest, revisionSummary } from './revision.ts'
import './plan.css'

export function outline(job: Job) {
  return job.blueprint ? planText(job.blueprint) : job.notes
}

const adjustedScope = '仅以以下范围为准，未保留的要求已取消，改写项替代原要求。'
type Item = { value:string, included:boolean }
type Scope = { steps:Item[], checks:Item[] }
type Draft = { manualOnly?:boolean, scope?:Scope, omitted?:number[], plan:string, answers:string[], extra:string, merged?:string, dismissed:boolean }

function readDraft(job: Job) {
  return recall<Draft>('proposal-' + job.id, {
    plan:recall('plan-' + job.id, outline(job)), answers:[], extra:'', dismissed:false,
  })
}

// Keep feedback separate even after merging. User prose may contain the label verbatim.
function feedback(draft:Draft) {
  return [draft.merged, draft.extra].filter(Boolean).join('\n')
}

function approvalBody(draft:Draft, answered:string[]) {
  const note = feedback(draft).trim()
  const constraint = draft.manualOnly === true && manualOnlyNote
  return [draft.plan.trim(), ...answered, note && feedbackLabel + note, constraint].filter(Boolean).join('\n')
}

function scopeEdited(job:Job, plan:string) {
  const original = outline(job).trim()
  const text = plan.trim()
  return !!job.blueprint && text !== original && !text.startsWith(original + '\n')
}

function planAnswers(job:Job | undefined, draft:Draft) {
  const questions = job?.blueprint?.questions ?? []
  const editable = !!job && scopeEdited(job, draft.plan)
  const omitted = questions.flatMap((_,i) => editable && draft.omitted?.includes(i) ? [i] : [])
  const answers = questions.map((_,i) => omitted.includes(i) ? '' : draft.answers[i]?.trim() || '')
  const answered = questions.flatMap((q,i) => answers[i] ? [q.question + '：' + answers[i]] : [])
  return { questions, editable, omitted, answers, answered }
}

export function OldPlan({ job, disabled, bring }: {
  job:Job, disabled:boolean, bring?:(input:string) => void,
}) {
  const draft = readDraft(job)
  const { answered, omitted } = planAnswers(job, draft)
  const text = draft.manualOnly || draft.merged?.trim() ? approvalBody(draft, answered)
    : [draft.plan, ...answered, draft.extra].filter(Boolean).join('\n').trim()
  return <details className="old-plan">
    <summary>查看计划</summary>
    {job.selection && <p>原选元素 · {job.selection}</p>}
    <p>{outline(job)}</p>
    {job.blueprint?.questions.map(q => <p key={q.question}>{q.question}</p>)}
    {(draft.manualOnly || draft.plan !== outline(job) || answered.length > 0 || feedback(draft)) && <>
      <b>本标签页草稿</b>
      {!!omitted.length && <p>草稿未包含 {omitted.length} 组问答</p>}
      <p>{text}</p>
      {bring && <button className="link" disabled={disabled || !text} onClick={() => bring(text)}>带回输入框</button>}
    </>}
  </details>
}

export function usePlan(job?: Job) {
  const key = 'proposal-' + job?.id
  const [saved, setSaved] = useState<{ key:string, draft:Draft, error:boolean }>()
  const draft:Draft = saved?.key === key ? saved.draft : job ? readDraft(job) : {
    plan:'', answers:[], extra:'', dismissed:false,
  }
  function update(change: Partial<Draft>) {
    const next = { ...draft, ...change }
    if (job && next.omitted?.length && !scopeEdited(job, next.plan)) next.omitted = []
    setSaved({ key, draft:next, error:!remember(key, next) })
  }
  const rules = planAnswers(job, draft)
  const { answered } = rules
  // If a follow-up introduced a new blocker, keep it explicitly undecided on
  // later revisions of the same scope. Never attach guesses or removed questions.
  const pending = job && revisionSummary(job.instruction) && !rules.editable
    ? rules.questions.flatMap((q,i) => rules.answers[i] ? [] : ['仍待确认，尚未选择 · ' + q.question])
    : []
  const first = rules.answers.findIndex((answer,i) => !answer && !rules.omitted.includes(i))
  const missing = first >= 0
  const empty = !draft.plan.trim() || draft.plan.trim() === adjustedScope
  const final = approvalBody(draft, answered)
  const overflow = final.length > MAX_PROMPT
  // ProposalReview edits the entire feedback field. A replacement awaits a fresh merge on the card.
  function updateReview(change:Partial<Draft>) {
    update(change.extra === undefined ? change : { ...change, merged:undefined })
  }
  return { proposal:job, pendingPlan:!!job && !draft.dismissed,
    draft:{ ...draft, extra:feedback(draft) }, update:updateReview, cardDraft:draft, updateCard:update,
    ...rules, first, missing, empty, pending, final, overflow, error:saved?.key === key && saved.error }
}

export function PlanCard({ state, addsAI, disabled, conflict, start, replan, bringDraft }: {
  addsAI:boolean, replan:(instruction:string) => void, conflict?:string, bringDraft?:() => void, state:ReturnType<typeof usePlan>, disabled:boolean, start:(plan:string) => void,
}) {
  const mode = useContext(GenerationContext)
  const unavailable = mode === 'unavailable'
  const { cardDraft:draft, updateCard:update, questions, answers, editable, omitted, answered, final, overflow, error } = state
  const dialog = useRef<HTMLDialogElement>(null)
  const fields = useRef<(HTMLFieldSetElement | null)[]>([])
  const { first, missing, empty } = state
  const brief = state.proposal?.blueprint
  const needsRevision = unavailable && !!brief?.architecture?.ai
  const original = state.proposal ? outline(state.proposal) : ''
  const item = (value:string) => ({ value, included:true })
  const scope = draft.scope ?? { steps:brief?.steps.map(item) ?? [], checks:brief?.checks.map(item) ?? [] }
  const revised = (rows:Scope) => !!brief && (['steps','checks'] as const).some(group =>
    rows[group].some((row,i) => !row.included || row.value !== brief[group][i]))
  const narrowed = (rows:Scope) => [...rows.steps, ...rows.checks].some(row => !row.included || !row.value.trim())
  function renderScope(rows:Scope) {
    const selected = (items:Item[]) => items.filter(row => row.included && row.value.trim()).map(row => row.value.trim())
    if (!brief || !revised(rows)) return original
    const steps = selected(rows.steps)
    const checks = selected(rows.checks)
    if (!narrowed(rows)) return planText({ ...brief, steps, checks })
    return [
      adjustedScope,
      ...steps.map((step,i) => (i+1) + '. ' + step),
      ...checks.map(check => '验收 · ' + check),
    ].join('\n')
  }
  // Only replace a known structured prefix. Appended user text is independent.
  const prefix = renderScope(scope)
  const structured = brief && (draft.plan === prefix || draft.plan.startsWith(prefix + '\n'))
  // Older drafts may already contain only the reduced text after a simple rewrite.
  const reduced = structured ? narrowed(scope) : draft.plan === adjustedScope || draft.plan.startsWith(adjustedScope + '\n')
  const instruction = revisionRequest([final, ...state.pending].join('\n'))
  const blocked = !!conflict || empty || disabled || !!draft.extra.trim()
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
    {addsAI && <p role="status">
      <strong>此方案建议新增应用内 AI。</strong>上一版仍可使用，AI 不会自动开启。
      {mode === 'local'
        ? '可勾选「只用本地逻辑」。即使启用 AI，每次调用前也会单独确认。'
        : '可补充「只用本地逻辑」后重新拟定。'}
    </p>}
    {brief && state.proposal?.notes.startsWith(incompleteDesign) && <p role="status">{incompleteDesign}</p>}
    {state.proposal?.selection && <p>原选元素 · {state.proposal.selection}</p>}
    {conflict && <p role="alert">已选 {conflict}，请先移除或放弃计划。</p>}
    {bringDraft && <div className="plan-actions">
      <span>有未发送的草稿</span>
      <button className="link" disabled={disabled} onClick={bringDraft}>带入草稿</button>
    </div>}
    {reduced ? <p>范围已调整，原目标、设计、数据说明和限制未自动保留。请重新核对数据保存、AI 发送范围、能力限制和答案，建议重新拟定计划。</p> : structured && <>
      <p><strong>{brief.goal}</strong></p>
      <p>数据保存 · {brief.storage}</p>
      {brief.architecture && <p>{draft.manualOnly ? '已选择只用本地逻辑，本轮不启用应用内 AI。' : brief.architecture.ai
        ? (unavailable ? '原方案中的应用内 AI 当前不可用 · ' : '按新输入生成 · ') + brief.architecture.ai.purpose + '（发送：' + brief.architecture.ai.input + '，返回：' + brief.architecture.ai.output + '）'
        : '按本地规则处理，无需每次生成。'}</p>}
    </>}
    {!!questions.length && <div className="plan-actions">
      <strong>关键规则 · {answered.length}/{questions.length - omitted.length}</strong>
      {!!omitted.length && <span className="plan-badge">本次未包含 {omitted.length} 组问答</span>}
      {missing && <button className="link" onClick={locate}>去回答第 {first+1} 题</button>}
    </div>}
    {questions.map(({ question, choices }, i) => {
      const excluded = omitted.includes(i)
      function answer(value:string) {
        const next = [...draft.answers]
        next[i] = value
        update({ answers:next })
      }
      return <fieldset key={question} tabIndex={-1} ref={el => { fields.current[i] = el }} disabled={disabled}>
        <legend>{i+1}. {question}</legend>
        {editable && <label className="plan-include">
          <input type="checkbox" checked={!excluded} aria-label={'保留第 ' + (i+1) + ' 题及答案'}
            onChange={e => update({ omitted:e.target.checked ? omitted.filter(n => n !== i) : [...omitted,i] })}/>
          {excluded ? '已移除，勾选找回问答' : '保留此题及答案'}
        </label>}
        {!excluded && <>
          {choices.map(choice => <button key={choice} aria-pressed={answers[i] === choice}
            onClick={() => answer(choice)}>{choice}</button>)}
          <textarea rows={1} aria-label={'自定义答案 ' + (i+1)} placeholder="选择上方选项或自行填写"
            value={draft.answers[i] ?? ''} onChange={e => answer(e.target.value)}/>
        </>}
      </fieldset>
    })}
    {structured && <div className="plan-scope">
      <p>逐条改写会保留目标、设计、数据说明和限制。取消勾选或清空条目后，仅保留剩余步骤和验收项。直接改写正文后，请在正文中继续调整范围。</p>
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
        if (window.confirm('恢复将替换当前正文，包括逐条修改。答案和补充会保留。所有问题将恢复为必答。确定恢复？')) edit(original)
      }}>恢复原计划</button>}
    </div>
    <textarea aria-label="编辑计划" value={draft.plan} readOnly={disabled}
      onChange={e => edit(e.target.value)}/>
    <dialog className="plan-dialog" ref={dialog} aria-label="大屏编辑">
      <div className="plan-actions"><strong>最终正文</strong>
        <button className="link" onClick={() => dialog.current?.close()}>完成编辑</button>
      </div>
      <textarea aria-label="大屏正文" value={draft.plan} readOnly={disabled} onChange={e => edit(e.target.value)}/>
      <span>{final.length} / {MAX_PROMPT} · 含问答和反馈，修改同步到本标签页草稿</span>
    </dialog>
    {draft.merged !== undefined && <label>已合入的反馈（优先于问答）
      <textarea aria-label="已合入的反馈" value={draft.merged} readOnly={disabled}
        onChange={e => update({ merged:e.target.value })}/>
    </label>}
    {unavailable ? <p>重拟和构建可能产生模型调用费用。<strong>{brief?.architecture?.ai && '原方案依赖应用内 AI。'}成品当前无法调用应用内 AI。</strong>{needsRevision ? '请先补充手动输入等修改要求，再点' : '可补充手动输入的要求，再点'}「重新拟定」。</p>
      : !draft.manualOnly && brief?.architecture && <p>确认构建只授权生成应用。如果成品需要使用应用内 AI，每次使用前都会另行确认。两者分别计入个人 Codex 用量。</p>}
    {!missing && draft.plan.trim() && !draft.extra.trim() && <details className="plan-review">
      <summary>核对提交内容 · {final.length} / {MAX_PROMPT}</summary>
      <p>{final}</p>
    </details>}
    {error && <p role="alert">暂存失败，请先复制内容再刷新。</p>}
    {overflow ? <p role="alert">计划、答案和补充合计超过 {MAX_PROMPT} 字，请精简。</p>
      : draft.extra.trim() ? <p>请先补充到计划，或清空下方输入。</p>
      : missing ? <button className="link" onClick={locate}>请回答{omitted.length ? '保留的' : '所有'}问题后确认。前往第 {first+1} 题</button> : null}
    <p>重新拟定会使用模型额度，发送当前正文、已答内容和反馈。旧计划可回看，新计划需确认后才构建。</p>
    {!blocked && <details className="revision-review">
      <summary>核对重拟内容 · {instruction.length} / {MAX_PROMPT}</summary>
      <p>{instruction}</p>
    </details>}
    {state.pending.map(q => <p key={q}>{q}</p>)}
    {empty && <p>请先填写计划内容。</p>}
    {!overflow && instruction.length > MAX_PROMPT && <p role="alert">含重拟指令超过 {MAX_PROMPT} 字，请精简后重新拟定。</p>}
    <ManualOnly checked={draft.manualOnly} disabled={disabled} update={update}/>
    <div className="plan-actions">
      <button className="link" disabled={blocked || error || instruction.length > MAX_PROMPT}
        onClick={() => replan(instruction)}>重新拟定</button>
      <button className="link" disabled={disabled} onClick={() => update({ dismissed:true })}>放弃计划</button>
      <button disabled={blocked || needsRevision || overflow || missing}
        className="primary" onClick={() => start(final)}><Hammer size={15}/>确认构建</button>
    </div>
  </div>
}
