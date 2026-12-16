import type { CreateProject, Problem, Project, UpdateProject } from '../../shared/contracts.ts'

export class ProjectError extends Error {
  code: Problem['code']
  constructor(problem: Problem) {
    super(problem.message)
    this.code = problem.code
  }
}

async function request<T>(path: string, method: string = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api/projects' + path, {
    method,
    signal: AbortSignal.timeout(12000),
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const value = await res.json()
  if (!res.ok) throw new ProjectError(value)
  return value
}

export const api = {
  list() {
    // 首次使用的同源标签页依次取列表，先完成的请求负责写入工作区 Cookie。
    const load = async () => (await request<{ projects: Project[] }>('')).projects
    return navigator.locks ? navigator.locks.request('atoms-workspace', load) : load()
  },
  get: async (id: string) => (await request<{ project: Project }>('/' + id)).project,
  create: async (input: CreateProject) =>
    (await request<{ project: Project }>('', 'POST', input)).project,
  update: async (id: string, input: UpdateProject) =>
    (await request<{ project: Project }>('/' + id, 'PATCH', input)).project,
}

export function explain(error: unknown) {
  return error instanceof ProjectError ? error.message : '暂时连不上工作区，请检查连接后重试。'
}

export const projectURL = (id: string) => '/projects/' + id

// 输入草稿只在本标签页保留。已保存的项目以服务端数据为准。
export function recall<T>(key: string, fallback: T): T {
  try {
    const value = sessionStorage.getItem('draft:' + key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}
export function remember(key: string, value: unknown) {
  try {
    if (value == null) sessionStorage.removeItem('draft:' + key)
    else sessionStorage.setItem('draft:' + key, JSON.stringify(value))
  } catch {
    // 隐私窗口可能不允许使用会话存储，仍可提交表单。
  }
}
