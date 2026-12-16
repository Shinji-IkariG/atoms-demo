import { createHash, randomBytes } from 'node:crypto'
import express from 'express'
import type { ErrorRequestHandler, Response } from 'express'
import { createProject, initialTitle, updateProject } from '../shared/contracts.ts'
import type { ProblemCode } from '../shared/contracts.ts'
import type { Store } from './database.ts'

function fail(res: Response, status: number, code: ProblemCode, message: string) {
  res.status(status).json({ code, message })
}
function missing(res: Response) {
  fail(res, 404, 'NOT_FOUND', '此工作区没有这个项目。请检查地址，或回到原来的浏览器。')
}
function invalid(res: Response) {
  fail(res, 400, 'INVALID_REQUEST', '请检查项目名称和需求内容。')
}

export function projectApi(store: Store) {
  const router = express.Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  router.get('/health', (_req, res) => res.json({ status: 'ok', generation: false }))

  router.use((req, res, next) => {
    const read = req.method === 'GET' || req.method === 'HEAD'
    const origin = req.get('Origin')
    if (req.get('Sec-Fetch-Site') === 'cross-site' ||
        (!read && origin && origin !== req.protocol + '://' + req.get('Host'))) {
      return fail(res, 403, 'BAD_ORIGIN', '请从当前工作区重新打开页面。')
    }
    if ((req.method === 'POST' || req.method === 'PATCH') && !req.is('application/json')) return invalid(res)
    // 只有项目列表可以初始化工作区，避免禁用 Cookie 后写入无法找回的草稿。
    let session = req.get('Cookie')?.match(/(?:^|;\s*)atoms_workspace=([a-f0-9]{64})(?=;|$)/)?.[1]
    if (!session) {
      if (req.method === 'GET' && req.path.startsWith('/projects/')) return missing(res)
      if (req.method !== 'GET' || req.path !== '/projects') return fail(res, 401, 'SESSION_REQUIRED', '请允许本站使用 Cookie，并刷新页面后重试。')
      session = randomBytes(32).toString('hex')
      res.cookie('atoms_workspace', session, {
        httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 180 * 24 * 3600 * 1000,
      })
    }
    res.locals.owner = createHash('sha256').update(session).digest('hex')
    next()
  })
  router.use(express.json({ limit: '64kb' }))
  router.get('/projects', (_req, res) => res.json({ projects: store.list(res.locals.owner) }))
  router.get('/projects/:id', (req, res) => {
    const project = store.find(res.locals.owner, req.params.id)
    if (!project) return missing(res)
    res.json({ project })
  })
  router.post('/projects', (req, res) => {
    const data = createProject.safeParse(req.body)
    if (!data.success) return invalid(res)
    const input = data.data
    const project = store.create(res.locals.owner, input)
    if (project) return res.status(201).json({ project })
    const existing = store.find(res.locals.owner, input.id)
    if (existing && existing.prompt === input.prompt &&
        existing.title === (input.title ?? initialTitle(input.prompt))) {
      return res.json({ project: existing })
    }
    fail(res, 409, 'CONFLICT', '这个创建请求已经处理。请检查最近项目，或修改内容后重新创建。')
  })
  router.patch('/projects/:id', (req, res) => {
    const data = updateProject.safeParse(req.body)
    if (!data.success) return invalid(res)
    const input = data.data
    const project = store.update(res.locals.owner, req.params.id, input)
    if (project) return res.json({ project })
    const latest = store.find(res.locals.owner, req.params.id)
    if (!latest) return missing(res)
    // 写入已成功但响应丢失时，重试完全相同的更改只返回现有结果。
    if (latest.revision === input.revision + 1 &&
        (input.title === undefined || input.title === latest.title) &&
        (input.prompt === undefined || input.prompt === latest.prompt) &&
        (input.favorite === undefined || input.favorite === latest.favorite)) {
      return res.json({ project: latest })
    }
    fail(res, 409, 'CONFLICT', '项目已在其他页面更新，请刷新后再试。')
  })
  router.use((_req, res) => fail(res, 404, 'NOT_FOUND', '没有找到该接口。'))
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error.status === 413) return fail(res, 413, 'TOO_LARGE', '请求过大，请缩短需求。')
    if (error.status >= 400 && error.status < 500) return invalid(res)
    console.error('Project API:', error.code ?? 'unknown')
    fail(res, 503, 'UNAVAILABLE', '项目服务暂时不可用，请稍后重试。')
  }
  router.use(handleError)
  return router
}
