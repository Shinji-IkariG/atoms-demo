import { executionPause } from './execution-limits.ts'
import type { z } from 'zod'
import { agentBuild, type AgentBrief, type AgentResult, type BuildPhase } from '../shared/contracts.ts'
import { normalizeDecision } from './decision.ts'
import { designProduct, scopeShape, type Ask, type DesignAsk, type Checkpoint } from './product-design.ts'
import { needsProductReview } from './product-depth.ts'
import { needsRevisionReview } from './revision-risk.ts'
import { chooseStudio, couldCompose, needsEditorialWorkflow } from './studio/selection.ts'
import { studioBuild, isLargeEdit } from './studio/delivery.ts'
import { readComposition } from './studio/compile.ts'
import { finalActionProof, promptFor, scenarioGuidance, schemaFor } from './prompt.ts'
import { validateFiles } from '../server/validate.ts'
import { applyRepair, repairPrompt, repairSchema } from './source-repair.ts'
import { unsupportedRepair } from './repair-delta.ts'
import { verifiedRepair } from './verified-repair.ts'
import { incrementalPrompt } from './incremental.ts'
import { criticPrompt, criticSchema, parseCritique } from './product-critic.ts'
import { type generationBudget, ReviewBudgetExceeded } from './review-budget.ts'
import { noticeFirst } from '../shared/review-notice.ts'
import { flagReview } from './review-hint.ts'
import { followupRules, reviewEvidence } from './quality-review.ts'

type Built = z.infer<typeof agentBuild>
type Assessment = ReturnType<typeof parseCritique>

// Editing a large, multi-view app must not require regenerating the entire source in a single reply.
async function editExisting(brief:AgentBrief, ask:Ask) {
  // Reuse the build scenario contract, but ask for a patch instead of replacement files.
  const schema = schemaFor('build')
  const properties:Record<string,object> = { ...schema.properties, patch:repairSchema }
  delete properties.files
  delete properties.suggestions
  const output = { ...schema, properties, required:Object.keys(properties) }
  const instructions = [
    'Include blueprint (actual design after the edits, questions:[], accurate runtime AI declaration), title, notes, scenario and patch. Never claim tests ran.',
    'The patch has 1–12 edits with file, find, replace. Match literal text exactly once each in the original file. Keep anchors short (max 2000 chars), unique and nonoverlapping. No more than half a file may be matched. Each replacement ≤8000 characters. Keep all edits under 24000 characters together.',
    scenarioGuidance,
    incrementalPrompt(brief),
  ].join('\n')
  const raw = await ask(instructions, output, 'medium','compose')
  const {patch,...plan} = JSON.parse(raw)
  const files = applyRepair(brief.current!,JSON.stringify(patch))
  const candidate = normalizeDecision(brief,JSON.stringify({...plan,files,suggestions:[]}))
  if (!('files' in candidate)) throw Error('No incremental output')
  const built = agentBuild.parse(candidate)
  const before = brief.previousScenario
  const next = built.scenario
  if (!before) return built
  // New steps get their own trial; the store attaches the base scenario separately.
  // A renamed copy is still a regression. Retain it across later edits, including reopen.
  if (next && (next.steps.length !== before.steps.length || next.steps.some((step,i) => {
    const old = before.steps[i]!
    return step.action !== old.action || step.selector !== old.selector ||
      (['fill','select','contains','value'].includes(step.action) && step.value !== old.value)
  }))) return built
  const reopen = next?.reopen
  const scenario = reopen?.input && reopen.target ? { ...before, reopen } : before
  return warning({ ...built, scenario }, '沿用上版操作，本次改动请手动核对。')
}

function validate(candidate:Built) {
  validateFiles(candidate.files,candidate.blueprint?.architecture)
  return agentBuild.parse(candidate)
}

function warning(candidate:Built,note:string):Built {
  const text = noticeFirst(note,candidate.notes)
  return {...candidate, notes:text}
}

const reviewRules = `${finalActionProof} Weak scenario evidence alone is no product defect. Never change UI to fit tests. Preserve business results, reopen checks and prior regressions.
For appStore writes, stage changes separately and check set in try/catch. Only on true adopt changes, clear drafts or show success. On false or throw clear stale success, show a visible save error, keep drafts editable and prior records intact, and allow retry. On false explain the capacity limit and suggest reducing data.`

async function assess(brief:AgentBrief,built:Built,ask:Ask, followup?:{
  before:Built['files'], blockers:Assessment['issues']
}):Promise<Assessment> {
  const evidence = reviewEvidence(brief,built)
  const prompt = (followup ? followupRules + '\n' : '') + reviewRules + '\n' +
    criticPrompt(brief,built,followup ? {...evidence,followup} : evidence)
  const raw = await ask(prompt,criticSchema,'medium','review')
  return parseCritique(raw)
}

// A separate model evaluates the product. Its assessment is not a browser result.
async function improve(brief:AgentBrief, built:Built, ask:Ask, signal:AbortSignal, remaining:()=>number):Promise<Built> {
  const architecture=built.blueprint?.architecture
  if (!architecture) return validate(built)
  let assessment:Assessment
  let usable=true
  try { validate(built) } catch { usable=false }
  if (usable) {
    try { assessment = await assess(brief,built,ask) }
    catch (error) {
      signal.throwIfAborted()
      if (error instanceof ReviewBudgetExceeded) return flagReview(built,'时间不足，独立复核未完成。')
      return flagReview(built,'独立复核未完成。')
    }
    if (!assessment.issues.some(x=>x.priority==='must')) return built
    // A patch to a usable build may only be adopted after another independent review.
    // Selection and its retry may already have spent two of the five shared calls.
    if (remaining()<2) return flagReview(built,'剩余调用次数不足以修订并再次复核，已保留初稿。',assessment.issues)
  } else {
    assessment={issues:[{priority:'must',risk:'outcome',checkpoint:0,gap:'代码未通过保存前的语法或能力检查。',change:'检查源文件语法、资源限制和已声明的运行时文字生成调用，保留已有功能。'}]}
  }
  let patched:Built|undefined
  try {
    const instructions = reviewRules + '\n' +
      'appStore.set true confirms only the current view. The host reports online save status. Never claim server confirmation or fake network retries.\n' +
      repairPrompt(brief,built.files,{architecture,scenario:built.scenario,issues:assessment.issues})
    const raw = await ask(instructions,repairSchema,'medium','repair')
    const files = usable ? verifiedRepair(built.files,raw,architecture,built.scenario??null,brief.previousScenario) : applyRepair(built.files,raw)
    patched = validate({...built,files})
    const blockers = assessment.issues.filter(issue=>issue.priority==='must')
    const after = await assess(brief,patched,ask,usable ? {before:built.files,blockers} : undefined)
    const remaining = after.issues.filter(issue=>issue.priority==='must')
    if (usable) {
      // Only a strict subset of confirmed, unchanged blockers permits a partial repair.
      const original = new Set(blockers.map(issue=>JSON.stringify(issue)))
      const subset = remaining.every(issue=>original.delete(JSON.stringify(issue)))
      const downgraded = after.issues.some(issue=>issue.priority==='should' &&
        blockers.some(old=>(old.checkpoint===issue.checkpoint && old.risk===issue.risk) ||
          (old.gap===issue.gap && old.change===issue.change)))
      if (!subset || !original.size || downgraded ||
          unsupportedRepair(built.files,files,blockers.filter(issue=>original.has(JSON.stringify(issue)))))
        return flagReview(built,'关键流程仍需核实，自动修改未采用。',assessment.issues)
    }
    if (!remaining.length) return patched
    return flagReview(patched,'本版已修订，仍有操作待核实。',remaining)
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof ReviewBudgetExceeded) {
      if (usable) return flagReview(built,'复核时间不足，已保留本次生成的初稿。',assessment.issues)
      if (patched) return flagReview(patched,'修订后代码已通过校验，时间不足未完成独立复核。')
    }
    if (!usable) throw Error('Unusable product')
    return flagReview(built,'独立复核有待解决项，已保留修订前的候选结果。',assessment.issues)
  }
}

const effectGuide = 'Report changesLinkedRecords as true only when one requested action must also change another independent record, balance, occupancy or waitlist and failure must leave both sides unchanged. Use false for a single record edit, derived displays, read-only exports or clarification. Report the required effect even if implementation is incomplete. Do not add features.'

async function composeBuild(brief:AgentBrief, ask:Ask, deep:boolean) {
  const base = schemaFor('build')
  const prompt = promptFor(brief)
  const effort = deep ? 'medium' : 'low'
  if (brief.current || brief.selection) {
    return {raw:await ask(prompt,base,effort,'compose'), changesLinkedRecords:false}
  }
  const schema = {
    ...base, required:[...base.required,'changesLinkedRecords'],
    properties:{...base.properties, changesLinkedRecords:{type:'boolean'}},
  }
  const raw = await ask(effectGuide + '\n' + prompt,schema,effort,'compose')
  try {
    const {changesLinkedRecords,...decision} = JSON.parse(raw)
    return {raw:JSON.stringify(decision), changesLinkedRecords:changesLinkedRecords === true}
  } catch {
    throw Error('Invalid model response')
  }
}

type ModelTurn = (...args:[...Parameters<Ask>, signal:AbortSignal]) => Promise<string>

export function productProgress(send:(message:unknown)=>void) {
  let started=false
  let initialPhase:BuildPhase|undefined
  const notify:Checkpoint = (phase,planPreview) => {
    if (started) send({type:'phase',phase,...(planPreview && {planPreview})})
    else initialPhase=phase
  }
  return {
    notify,
    start(turn:AbortSignal) {
      if (started || turn.aborted) return
      started=true
      send({type:'started'})
      if (initialPhase) notify(initialPhase)
    },
  }
}

export async function createProduct(brief:AgentBrief, turn:ModelTurn, limit:AbortSignal | ReturnType<typeof generationBudget>, notify:Checkpoint=()=>{}):Promise<AgentResult> {
  const signal = 'signal' in limit ? limit.signal : limit
  let calls=0
  const remaining=()=>5-calls
  let last:BuildPhase|undefined
  const phase:Checkpoint = (value,preview) => {
    signal.throwIfAborted()
    if (last===value) return
    if (brief.kind==='plan' && last==='discovery' && value==='design' && preview) notify(value,preview)
    else notify(value)
    last=value
  }
  const ask:DesignAsk = async(prompt,schema,effort,stage,preview) => {
    if (remaining()<=0) throw Error('Generation budget exhausted')
    const execute = (turnSignal:AbortSignal) => {
      calls++
      phase(stage,preview)
      turnSignal.throwIfAborted()
      return turn(prompt,schema,effort,stage,turnSignal)
    }
    const raw = await ('run' in limit ? limit.run(stage,execute) : execute(signal))
    signal.throwIfAborted()
    return raw
  }
  signal.throwIfAborted()
  if (brief.kind==='plan') {
    const plan=await designProduct(brief,ask)
    // Keep pending decisions intact. Surface an overlooked conflict before approval.
    if (plan.blueprint?.questions.length) return plan
    const pause=executionPause(brief,plan.blueprint)
    return pause ? {...plan,blueprint:pause.blueprint,notes:noticeFirst(pause.notes,plan.notes)} : plan
  }
  const existing=readComposition(brief.current)
  const tryStudio=!brief.selection && (couldCompose(brief)||!!existing)
  if (tryStudio) {
    const selected=await chooseStudio(brief,ask,existing)
    if (selected) {
      phase('compose')
      const product=studioBuild(selected,!!existing)
      const pause=executionPause(brief,product.blueprint)
      if (pause) return pause
      phase('review')
      return validate(product)
    }
  }
  if (isLargeEdit(brief)) {
    const changed=await editExisting(brief,ask)
    return executionPause(brief,changed.blueprint) ?? improve(brief,changed,ask,signal,remaining)
  }
  // An approved multi-format workflow still needs implementation and review
  // when the studio cannot express it, even if its description is brief.
  const deep=tryStudio || scopeShape(brief) || (!brief.selection && needsEditorialWorkflow(brief))
  const {raw,changesLinkedRecords}=await composeBuild(brief,ask,deep)
  const result=normalizeDecision(brief,raw)
  if (!('files' in result)) return result
  const built=agentBuild.parse(result)
  const pause=executionPause(brief,built.blueprint)
  if (pause) return pause
  const review = deep || needsProductReview(brief,built.blueprint) || needsRevisionReview(brief) || changesLinkedRecords
  return review ? improve(brief,built,ask,signal,remaining) : validate(built)
}
