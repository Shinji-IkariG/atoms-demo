import type { PreviewKey, TrialPreview, TrialSnapshot } from '../../shared/trials.ts'
import type { Report, ReportInput } from '../../shared/checks.ts'
import type {
  AppState, Availability, CreateProject, EditFiles, ForkProject, Job, Problem, Project, Provider, SaveState, StartJob,
  UpdateProject, Version, Workspace,
} from '../../shared/contracts.ts'

export class ProjectError extends Error {
  code: Problem['code']
  constructor(problem: Problem) {
    super(problem.message)
    this.code = problem.code
  }
}
export type Health = { generation: boolean, provider: Provider, availability:Availability, trials?: boolean }
const healthNames: Record<Availability,string> = {
  ready:'已连接', busy:'任务已满', offline:'连接中断', disabled:'未启用', incompatible:'版本不匹配',
  login:'上次授权失败', limit:'上次请求受限',
}
export function healthName(health?: Health) {
  return health ? healthNames[health.availability] ?? (health.generation ? '已连接' : '未连接') : '连接中'
}

async function request<T>(path: string, method: string = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api/projects' + path, {
    method, signal: AbortSignal.timeout(12000),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const value = await res.json()
  if (!res.ok) throw new ProjectError(value)
  return value
}
export const api = {
  async health(): Promise<Health> {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(4500) })
    if (!res.ok) throw Error('unavailable')
    return res.json()
  },
  list() {
    const load = async () => (await request<{ projects: Project[] }>('')).projects
    return navigator.locks ? navigator.locks.request('atoms-workspace', load) : load()
  },
  create: async (input: CreateProject) =>
    (await request<{ project: Project }>('', 'POST', input)).project,
  previewExample(key:PreviewKey) {
    const now=new Date()
    const day=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
    return request<TrialPreview>('/examples/'+key+'/preview?day='+day)
  },
  fromExample: async (id: string, key: 'editorial' | 'repair' | 'drafts' | 'explain' | 'cups' | 'index', trial?: TrialSnapshot) =>
    (await request<{ project: Project }>('/from-example', 'POST', { id, key, trial })).project,
  update: async (id: string, input: UpdateProject) =>
    (await request<{ project: Project }>('/' + id, 'PATCH', input)).project,
  workspace: (id: string) => request<Workspace>('/' + id + '/workspace'),
  start: (id: string, input: StartJob) => request<Job>('/' + id + '/jobs', 'POST', input),
  job: (id: string, jobId: string) => request<Job>('/' + id + '/jobs/' + jobId),
  stop: (id: string, jobId: string) => request<Job>('/' + id + '/jobs/' + jobId + '/stop', 'POST', {}),
  watch: (id: string, jobId: string) => new EventSource('/api/projects/' + id + '/jobs/' + jobId + '/events'),
  version: (id: string, versionId: string) => request<Version>('/' + id + '/versions/' + versionId),
  verify: (id: string, versionId: string, input: ReportInput) =>
    request<Report>('/' + id + '/versions/' + versionId + '/verification', 'PUT', input),
  fork: async (id: string, versionId: string, input: ForkProject) =>
    (await request<{ project: Project }>('/' + id + '/versions/' + versionId + '/fork', 'POST', input)).project,
  restore: (id: string, versionId: string, baseId: string) =>
    request<Workspace>('/' + id + '/versions/' + versionId + '/restore', 'POST', { baseId }),
  edit: (id: string, input: EditFiles) => request<Workspace>('/' + id + '/edits', 'POST', input),
  save: (id: string, input: SaveState) => request<AppState>('/' + id + '/data', 'PUT', input),
}
export function explain(error: unknown) {
  return error instanceof ProjectError ? error.message : '暂时连不上工作区，请检查连接后重试。'
}
export const projectURL = (id: string) => '/projects/' + id
export function recall<T>(key: string, fallback: T): T {
  try {
    const value = sessionStorage.getItem('draft:' + key)
    return value ? JSON.parse(value) : fallback
  } catch { return fallback }
}
export function remember(key: string, value: unknown) {
  try {
    if (value == null) sessionStorage.removeItem('draft:' + key)
    else sessionStorage.setItem('draft:' + key, JSON.stringify(value))
    return true
  } catch { return false }
}

// A successful submit can outlive its HTTP response and the page that sent it.
export function reconcileComposer(ws: Workspace) {
  const id = ws.project.id
  const pending = recall('pending-' + id, { id:'', fromComposer:false })
  const accepted = ws.jobs.find(j => j.id === pending.id)
  if (accepted) {
    if (pending.fromComposer) {
      const text = recall<string>('message-' + id, '')
      if (text.trim() === accepted.instruction) {
        remember('message-' + id, null)
        remember('mode-' + id, null)
      }
      remember('selection-' + id, null)
    }
    remember('pending-' + id, null)
  }
  return ws
}
