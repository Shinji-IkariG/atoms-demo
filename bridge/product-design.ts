import { agentPlan, type AgentBrief, type BuildPhase } from '../shared/contracts.ts'
import { normalizeDecision } from './decision.ts'
import { productDepth } from './product-depth.ts'
import { promptFor, schemaFor } from './prompt.ts'
import { incompleteDesign, noticeFirst } from '../shared/review-notice.ts'
import { ReviewBudgetExceeded } from './review-budget.ts'
import { reflectOnPlan } from './plan-reflection.ts'
import { designFidelity } from './design-fidelity.ts'

export type Ask = (prompt: string, schema: object, effort: 'low'|'medium'|'high', phase:BuildPhase) => Promise<string>
export type Checkpoint = (phase: BuildPhase) => void

export function scopeShape(brief: AgentBrief) {
  return productDepth(brief)==='platform'
}

// Shape is an internal model judgement, not a UI switch or an authority to broaden requirements.
function designSchema() {
  const base = schemaFor('plan')
  return { ...base, required:[...base.required,'shape'], properties:{
    ...base.properties,shape:{type:'string',enum:['focused','platform']},
  }}
}

export async function designProduct(brief: AgentBrief, ask:Ask) {
  const platform = scopeShape(brief)
  const prompt = [
    'Also report shape for routing. Use platform when recurring work needs multiple distinct linked workflows, even for a brief request. Use focused for a single outcome, static page or one tool. Do not expand the request to fit either category.',
    'Keep the proposal reviewable within a screen or two. Short specific steps and checks, concise module names and responsibilities. No invented file uploads, renderers, user accounts or phases. Omit extra functionality. All material is text provided by the user.',
    'When someone asks for multiple deliverables, name each explicitly. Describe their actual different production and review steps. Use concrete, readily distinguishable working surfaces where the user should switch tasks. Avoid navigation that only renames the same input.',
    'For editorial operations, local typesetting for illustrated cards and timed text storyboards can be built. They are NOT AI image/video files. Ask explicitly before using previews or an execution calendar in lieu of unsupported rendering or background publishing. Preserve copywriting and distinct script generation. Use local date and time for manual schedules.',
    ...(platform ? ['For linked work name the actor, action and shared record in each module. In checks give before/after values in the receiving view under the relevant filters. Pair recovery with a blocked action check: what stays unchanged, what input remains and how to retry once without duplicate effects.'] : []),
    promptFor(brief),
  ].join('\n')
  const raw = await ask(prompt,designSchema(),'low','discovery')
  let shape:string, draft:ReturnType<typeof agentPlan.parse>
  try {
    const {shape:kind,...plan}=JSON.parse(raw)
    if(!['focused','platform'].includes(kind)) throw Error()
    shape=kind
    draft=agentPlan.parse(normalizeDecision({...brief,kind:'plan'}, JSON.stringify(plan)))
  } catch { throw Error('Invalid planning response') }
  const b=draft.blueprint
  const actionable=b?.architecture && b.architecture.modules.length>=3 && b.steps.length>=3 && b.checks.length>=2
  const fidelity = designFidelity(brief, b, platform || shape === 'platform')
  if (((!platform && shape==='focused') || actionable) && !fidelity?.review) return draft
  // The reviewer has a fresh thread, the original user scope, and the draft. No access to saved records.
  let reviewed:string
  try { reviewed = await ask(reflectOnPlan(brief,draft),schemaFor('plan'),'medium','design') }
  catch (error) {
    if (!(error instanceof ReviewBudgetExceeded)) throw error
    return {...draft, notes:noticeFirst(incompleteDesign,draft.notes)}
  }
  const result = agentPlan.parse(normalizeDecision({...brief,kind:'plan'},reviewed))
  // A reviewer can refine the proposal, never answer or narrow a pending choice.
  if (b?.questions.length && !b.questions.every(q =>
    result.blueprint?.questions.some(next => next.question===q.question &&
      q.choices.length===next.choices.length && q.choices.every(c=>next.choices.includes(c))))) return draft
  return fidelity?.retainDraft(result.blueprint) ? draft : result
}
