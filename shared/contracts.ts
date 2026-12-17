import { z } from 'zod'
import { manualOnlyNote } from './manual-only.ts'
import { blueprint } from './intent.ts'
import type { Blueprint, PlanPreview } from './intent.ts'
import { scenario } from './checks.ts'
import type { Report, Scenario } from './checks.ts'
import { MAX_DATA, MAX_PROMPT, MAX_SOURCE, MAX_TITLE } from './limits.ts'

const text = z.string().refine(value => !value.includes('\0') && value.isWellFormed())
const revision = z.int().max(2147483647)
const title = text.trim().min(1).max(MAX_TITLE)
const prompt = text.trim().min(1).max(MAX_PROMPT)

export const createProject = z.strictObject({
  id: z.uuid(), prompt, title: title.optional(),
})
export const forkProject = z.strictObject({
  id: z.uuid(), title, revision: revision.positive(), dataRevision: revision.nonnegative().nullable(),
})
export const updateProject = z.strictObject({
  revision: revision.positive(), title: title.optional(), prompt: prompt.optional(), favorite: z.boolean().optional(),
}).refine(value => Object.keys(value).length > 1)

export const sourceFiles = z.strictObject({
  html: text.max(MAX_SOURCE), css: text.max(MAX_SOURCE), js: text.max(MAX_SOURCE),
}).refine(files => files.html.length + files.css.length + files.js.length <= MAX_SOURCE)

const jobRequest = z.strictObject({
  id: z.uuid(), kind: z.enum(['build', 'plan']), instruction: prompt,
  baseId: z.uuid().nullable(), revision: revision.positive().optional(), selection: text.trim().max(300).optional(),
  plan: prompt.optional(), proposalId: z.uuid().optional(), retryOf: z.uuid().optional(),
})
const manualSuffix = '\n' + manualOnlyNote
const submission = jobRequest.extend({ manualOnly: z.literal(true).optional() })
export const startJob = submission.extend({ plan: text.optional() })
  .refine(input => input.proposalId === undefined || input.retryOf === undefined)
  .refine(input => !input.manualOnly || (input.kind === 'build' && input.proposalId !== undefined &&
    input.plan?.trimStart().endsWith(manualSuffix)))
  .pipe(submission)
export const editFiles = z.strictObject({ id: z.uuid(), baseId: z.uuid(), files: sourceFiles })
export const restoreVersion = z.strictObject({ baseId: z.uuid() })
// PostgreSQL jsonb rejects NUL and unpaired surrogates, including in nested keys.
function validData(value: unknown, depth = 0): boolean {
  if (depth > 64) return false
  if (typeof value === 'string') return value.isWellFormed() && !value.includes('\0')
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || value == null) return true
  return Object.entries(value).every(([k, v]) => validData(k) && validData(v, depth + 1))
}
export const saveState = z.strictObject({
  versionId: z.uuid(), revision: revision.nonnegative(),
  values: z.record(z.string().min(1).max(120), z.unknown()).refine(value => {
    return validData(value) && Buffer.byteLength(JSON.stringify(value)) <= MAX_DATA
  }),
})
export const agentBrief = jobRequest.omit({ id: true, retryOf: true, proposalId: true, baseId: true, revision: true }).extend({
  original: prompt, current: sourceFiles.nullable(), previousScenario: scenario.nullish(),
  previousBlueprint: blueprint.nullish(),
})
export const agentPlan = z.strictObject({ title, notes: prompt, blueprint:blueprint.nullish() })
export const agentClarification = z.strictObject({
  title, notes:prompt, clarify:z.literal(true),
  blueprint:blueprint.refine(value => value.questions.length > 0),
})
export const nextStep = z.strictObject({
  // Match the editor’s UTF-16 length limits even with astral characters.
  label: text.trim().min(1).refine(value => value.length <= 24),
  instruction: text.trim().min(1).refine(value => value.length <= 240),
})
// Optional, per-version suggestions never invalidate a usable generated application.
export type NextStep = z.infer<typeof nextStep>
export const agentBuild = agentPlan.extend({
  files: sourceFiles, scenario: scenario.nullish().catch(null),
  suggestions:z.array(nextStep).max(2).nullish().catch(null),
}).refine(result => !result.blueprint?.questions.length)
export const buildResponse = z.union([agentBuild, agentClarification])
export type CreateProject = z.infer<typeof createProject>
export type ForkProject = z.infer<typeof forkProject>
export type UpdateProject = z.infer<typeof updateProject>
export type StartJob = z.infer<typeof startJob>
export type SaveState = z.infer<typeof saveState>
export type SourceFiles = z.infer<typeof sourceFiles>
export type AgentBrief = z.infer<typeof agentBrief>
export type AgentResult = z.infer<typeof buildResponse> | z.infer<typeof agentPlan>
export type EditFiles = z.infer<typeof editFiles>
export interface Project {
  id: string
  title: string
  prompt: string
  favorite: boolean
  revision: number
  createdAt: number
  updatedAt: number
  activeId: string | null
  activeNumber?: number | null
  latestStatus?: Job['status'] | null
  latestKind?: Job['kind'] | null
  latestBaseId?: string | null
  latestNeedsInput?: boolean
}
export type Mode = 'build' | 'plan'
export type Availability = 'ready' | 'busy' | 'offline' | 'disabled' | 'incompatible' | 'login' | 'limit'
export type Provider = 'local' | 'service' | 'disabled'
export type BuildPhase = 'discovery' | 'design' | 'compose' | 'review' | 'repair'
export type Stage = 'accepted' | 'generating' | 'checking' | 'complete' | 'failed' | 'stopped'
export type Job = Omit<StartJob, 'manualOnly' | 'retryOf' | 'proposalId' | 'kind' | 'plan' | 'selection' | 'revision'> & {
  kind: Mode | 'edit'
  requiresRuntimeAI?: boolean
  blueprint?: Blueprint | null
  plan: string | null
  selection: string | null
  status: 'running' | 'complete' | 'failed' | 'stopped'
  events: { stage: Stage, at: number, phase?: BuildPhase, planPreview?: PlanPreview }[]
  notes: string
  createdAt: number
}
export interface VersionInfo {
  contentAI?: boolean
  verification: Report | null
  id: string
  number: number
  notes: string
  createdAt: number
}
export interface Version extends VersionInfo {
  files: SourceFiles
  scenario: Scenario | null
  previousScenario: Scenario | null
  suggestions?: NextStep[] | null
}
export type AppState = Pick<SaveState, 'values' | 'revision'>
export interface Workspace {
  manualTrials?: true
  contentEnabled?: boolean
  project: Project
  jobs: Job[]
  versions: VersionInfo[]
  active: Version | null
  data: AppState
}
export type ProblemCode =
  | 'INVALID_REQUEST' | 'NOT_FOUND' | 'CONFLICT' | 'TOO_LARGE'
  | 'AI_DISABLED' | 'RATE_LIMIT' | 'TIMEOUT'
  | 'BAD_ORIGIN' | 'SESSION_REQUIRED' | 'UNAVAILABLE' | 'INVALID_CODE'
export interface Problem { code: ProblemCode, message: string }

export function initialTitle(text: string) {
  const line = text.trim().split(/[\n。！？!?]/u)[0]?.trim() || '未命名项目'
  const chars = Array.from(line)
  return chars.length > 24 ? chars.slice(0, 24).join('') + '…' : line
}
