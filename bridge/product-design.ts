import { isDeepStrictEqual } from 'node:util'
import { agentPlan, type AgentBrief, type BuildPhase } from '../shared/contracts.ts'
import type { PlanPreview } from '../shared/intent.ts'
import { normalizeDecision } from './decision.ts'
import { productDepth } from './product-depth.ts'
import { promptFor, schemaFor } from './prompt.ts'
import { incompleteDesign, noticeFirst } from '../shared/review-notice.ts'
import { ReviewBudgetExceeded } from './review-budget.ts'
import { reflectOnPlan } from './plan-reflection.ts'
import { resolvedScope, scopeClauses } from './resolved-scope.ts'
import { approvedWork } from './studio/coverage.ts'
import { designFidelity } from './design-fidelity.ts'

export type Ask = (prompt: string, schema: object, effort: 'low'|'medium'|'high', phase:BuildPhase) => Promise<string>
export type DesignAsk = (...args:[...Parameters<Ask>, preview?:PlanPreview]) => Promise<string>
export type Checkpoint = (phase: BuildPhase, preview?:PlanPreview) => void

export function scopeShape(brief: AgentBrief) {
  return productDepth(brief)==='platform'
}

// Shape is an internal model judgement, not a UI switch or an authority to broaden requirements.
const shapes = ['focused','linked','platform'] as const
type Shape = typeof shapes[number]

function designSchema() {
  const base = schemaFor('plan')
  return { ...base, required:[...base.required,'shape'], properties:{
    ...base.properties,shape:{type:'string',enum:shapes},
  }}
}

const money = /金额|单笔|\d\s*元|块钱|[¥$€£]|\b(?:amount|usd|dollars?|price|budget)\b/
const cap = /(?:上限|最多|至多|(?:不|不得|不能)超过|限额|≤|<=|\b(?:at most|up to|maximum|cap(?:ped)?|must not exceed|no more than|limit)\b)\s*(?:为|是|of|at|is|:)?\s*[¥$€£]?\s*(\d+(?:\.\d+)?)/

function duplicateRule(text:string) {
  if (!/重复|\bduplicates?\b/.test(text)) return
  if (/禁止重复|拒绝重复|不允许重复|不能重复|重复.{0,12}(?:无效|不计|拒绝)|\b(?:reject|ignore|block|no) duplicates?\b|\bduplicates?.{0,20}\b(?:invalid|rejected|ignored)\b/.test(text)) return 'reject'
  if (/允许重复|重复.{0,12}(?:有效|也计入|仍计入)|\b(?:allow|count) duplicates?\b|\bduplicates?.{0,20}\b(?:valid|allowed|count twice)\b/.test(text)) return 'allow'
}

// A focused scope suppresses general coverage review. Check only explicit
// rules against operational evidence, excluding a possible echo in the goal.
function focusedConflict(brief:AgentBrief, draft:ReturnType<typeof agentPlan.parse>) {
  const b = draft.blueprint
  const a = b?.architecture
  if (brief.plan || brief.current || brief.selection || !a || b.questions.length) return false
  const instruction = approvedWork(brief)
  const { text } = resolvedScope({...brief, instruction})
  let amount: string | undefined
  let rule: ReturnType<typeof duplicateRule>
  let disabled = false
  for (const { clause, resets } of scopeClauses(instruction)) {
    if (resets) {
      disabled = false
      amount = rule = undefined
    }
    if (text.includes(clause)) {
      if (money.test(clause)) amount = cap.exec(clause)?.[1] ?? amount
      rule = duplicateRule(clause) ?? rule
    }
    if (/(?:关闭|禁用|禁止|不用|不要|不使用|无需)\s*(?:应用内)?ai\s*$|\b(?:(?:no|without|disable|turn off) (?:in-app )?ai|ai (?:is )?disabled)\s*\.?$/.test(clause)) disabled = true
    else if (/(?:启用|开启|使用)\s*ai|\b(?:enable|use|turn on) ai\b/.test(clause)) disabled = false
  }
  if (disabled && a.ai) return true
  const evidence = [...b.steps, ...b.checks, b.storage, a.flow, a.recovery, ...a.modules]
    .map(line => line.normalize('NFKC').toLowerCase())
  if (amount && !evidence.some(line =>
    money.test(line) && Number(cap.exec(line)?.[1]) === Number(amount))) return true
  return !!rule && !evidence.some(line => duplicateRule(line) === rule)
}

export async function designProduct(brief: AgentBrief, ask:DesignAsk) {
  const platform = scopeShape(brief)
  const prompt = [
    'Also report shape for routing. Use platform when recurring work needs multiple distinct linked workflows, even for a brief request. Otherwise use linked when one action also changes another independent record, balance, occupancy or queue, even on a single page. Use focused for other simple outcomes including single-record edits, additions or deletions, ordinary filtering, styling and read-only displays. Do not expand scope to fit a category.',
    'Keep the proposal reviewable within a screen or two. Short specific steps and checks, concise module names and responsibilities. No invented file uploads, renderers, user accounts or phases. Omit extra functionality. All material is text provided by the user.',
    'When someone asks for multiple deliverables, name each explicitly. Describe their actual different production and review steps. Use concrete, readily distinguishable working surfaces where the user should switch tasks. Avoid navigation that only renames the same input.',
    'For editorial operations, local typesetting for illustrated cards and timed text storyboards can be built. They are NOT AI image/video files. Ask explicitly before using previews or an execution calendar in lieu of unsupported rendering or background publishing. Preserve copywriting and distinct script generation. Use local date and time for manual schedules.',
    ...(platform ? ['For linked work name the actor, action and shared record in each module. In checks give before/after values in the receiving view under the relevant filters. Pair recovery with a blocked action check: what stays unchanged, what input remains and how to retry once without duplicate effects.'] : []),
    promptFor(brief),
  ].join('\n')
  const raw = await ask(prompt,designSchema(),'low','discovery')
  let shape:Shape, draft:ReturnType<typeof agentPlan.parse>
  try {
    const {shape:kind,...plan}=JSON.parse(raw)
    if(!shapes.includes(kind)) throw Error()
    shape=kind
    draft=agentPlan.parse(normalizeDecision({...brief,kind:'plan'}, JSON.stringify(plan)))
  } catch { throw Error('Invalid planning response') }
  const b=draft.blueprint
  const actionable=b?.architecture && b.architecture.modules.length>=3 && b.steps.length>=3 && b.checks.length>=2
  const fidelity = designFidelity(brief, b, platform || shape === 'platform')
  const focused = !platform && shape === 'focused'
  if (shape !== 'linked' && (focused || actionable) && !fidelity?.review && !(focused && focusedConflict(brief, draft))) return draft
  // The reviewer has a fresh thread, the original user scope, and the draft. No access to saved records.
  const linked = shape === 'linked'
  const guidance = linked
    ? 'First-release checks: one action changing both sides. For transfers show equal loss and gain, total unchanged. For bookings show occupancy and reject double booking. On failure verify neither side changed.\n'
    : ''
  let reviewed:string
  const preview = b ? {goal:b.goal, modules:[...(b.architecture?.modules ?? b.steps)]} : undefined
  try { reviewed = await ask(guidance + 'Keep latest explicit numeric edits.\n' + reflectOnPlan(brief,draft,linked),schemaFor('plan'),'medium','design',preview) }
  catch (error) {
    if (!(error instanceof ReviewBudgetExceeded)) throw error
    return {...draft, notes:noticeFirst(incompleteDesign,draft.notes)}
  }
  const result = agentPlan.parse(normalizeDecision({...brief,kind:'plan'},reviewed))
  // A reviewer can refine the proposal, never answer or narrow a pending choice.
  if (b?.questions.length && !b.questions.every(q =>
    result.blueprint?.questions.some(next => next.question===q.question &&
      q.choices.length===next.choices.length && q.choices.every(c=>next.choices.includes(c))))) {
    // If restoring the questions reproduces the draft, no other edits were lost.
    if (result.blueprint?.questions.length === 0 &&
      isDeepStrictEqual({...result, blueprint:{...result.blueprint, questions:b.questions}}, draft)) return draft
    const notice = '复核遗漏或改动了待答问题，未采纳复核结果。请核对原方案与最新修改。'
    return {...draft, notes:noticeFirst(notice, draft.notes)}
  }
  return fidelity?.retainDraft(result.blueprint) ? draft : result
}
