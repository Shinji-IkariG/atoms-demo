import { createHash, randomBytes } from 'node:crypto'
import express from 'express'
import type { ErrorRequestHandler, Response } from 'express'
import { z } from 'zod'
import { contentRequest } from '../shared/content.ts'
import { contentService } from './content.ts'
import { reportInput } from '../shared/checks.ts'
import {
  createProject, editFiles, forkProject, initialTitle, restoreVersion, saveState, startJob, updateProject,
} from '../shared/contracts.ts'
import type { ProblemCode } from '../shared/contracts.ts'
import type { Store } from './database.ts'
import { ApiError, conflict, missing } from './problem.ts'
import { createRunner } from './runner.ts'
import { provider } from './provider.ts'
import { validateFiles } from './validate.ts'
import { previewKeys } from '../shared/trials.ts'
import { previewExample } from './trials.ts'

function fail(res: Response, status: number, code: ProblemCode, message: string) {
  res.status(status).json({ code, message })
}
function invalid() {
  return new ApiError(400, 'INVALID_REQUEST', '请检查输入的内容和长度。')
}
function body<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw invalid()
  return result.data
}
export function projectApi(store: Store, runner = createRunner(store, provider('disabled')), options?: { trials?: boolean }) {
  const router = express.Router()
  // The local Compose demo can copy bundled apps without enabling a generator.
  // A service provider never inherits this capability from its environment.
  const manualTrials = runner.generator.mode === 'disabled' && options?.trials === true
  const examples = runner.generator.mode === 'local' || manualTrials
  const content = contentService(store, runner.generator)
  async function workspace(owner: string, id: string) {
    return {
      ...await store.workspace(owner, id), contentEnabled:content.enabled,
      ...(manualTrials ? { manualTrials:true } : {}),
    }
  }
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (examples && !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.get('Host') || '')) {
      throw new ApiError(403, 'BAD_ORIGIN', '私人工作区只允许本机访问。')
    }
    next()
  })
  router.get('/health', async (_req, res) => {
    await store.ping()
    const { generator } = runner
    const availability = generator.availability ? await generator.availability() :
      await generator.ready() ? 'ready' : 'offline'
    res.json({ status:'ok', generation:availability === 'ready', provider:generator.mode, availability,
      ...(manualTrials ? { trials:true } : {}) })
  })

  router.use((req, res, next) => {
    const read = req.method === 'GET' || req.method === 'HEAD'
    const origin = req.get('Origin')
    const site = req.get('Sec-Fetch-Site')
    if ((site && !['same-origin', 'none'].includes(site)) ||
        (origin && origin !== req.protocol + '://' + req.get('Host'))) {
      return fail(res, 403, 'BAD_ORIGIN', '请从当前工作区重新打开页面。')
    }
    if (!read && ['POST','PATCH','PUT'].includes(req.method) && !req.is('application/json')) throw invalid()
    let session = req.get('Cookie')?.match(/(?:^|;\s*)atoms_workspace=([a-f0-9]{64})(?=;|$)/)?.[1]
    if (!session) {
      if (req.method === 'GET' && req.path.startsWith('/projects/')) throw missing()
      if (req.method !== 'GET' || req.path !== '/projects') return fail(res, 401, 'SESSION_REQUIRED', '请允许本站使用 Cookie，并刷新页面后重试。')
      session = randomBytes(32).toString('hex')
      res.cookie('atoms_workspace', session, {
        httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 180 * 24 * 3600 * 1000,
      })
    }
    res.locals.owner = createHash('sha256').update(session).digest('hex')
    next()
  })
  for (const field of ['id', 'jobId', 'versionId']) {
    router.param(field, (_req, _res, next, value) => {
      if (!z.uuid().safeParse(value).success) return next(missing())
      next()
    })
  }
  router.use('/projects/:id/edits', express.json({ limit: '768kb' }))
  router.use('/projects/:id/data', express.json({ limit: '112kb' }))
  router.use('/projects/from-example', express.json({ limit: '112kb' }))
  router.use(express.json({ limit: '64kb' }))
  router.get('/projects', async (_req, res) => res.json({ projects: await store.list(res.locals.owner) }))
  router.get('/projects/examples/:key/preview', (req, res) => {
    const key = z.enum(previewKeys).safeParse(req.params.key)
    if (!examples || !key.success) throw missing()
    const {day} = body(z.strictObject({day:z.iso.date().optional()}),req.query)
    res.json(previewExample(key.data,day))
  })
  router.get('/projects/:id', async (req, res) => {
    const project = await store.find(res.locals.owner, req.params.id)
    if (!project) throw missing()
    res.json({ project })
  })
  const fromExample = z.strictObject({
    id: z.uuid(), key: z.enum(['editorial', 'repair', 'drafts', 'explain', 'cups', 'index']),
    trial: z.strictObject({ revision:z.string().regex(/^[a-f0-9]{64}$/), values:saveState.shape.values }).optional(),
  })
  router.post('/projects/from-example', async (req, res) => {
    if (!examples) throw missing()
    const { id, key, trial } = body(fromExample, req.body)
    const { project, created } = await store.fromExample(res.locals.owner, id, key, trial)
    res.status(created ? 201 : 200).json({ project })
  })
  router.post('/projects', async (req, res) => {
    const input = body(createProject, req.body)
    const project = await store.create(res.locals.owner, input)
    if (project) return res.status(201).json({ project })
    const existing = await store.find(res.locals.owner, input.id, true)
    if (existing && existing.prompt === input.prompt &&
        (existing.title === (input.title ?? initialTitle(input.prompt)) || (!input.title && existing.activeId))) {
      return res.json({ project: existing })
    }
    throw conflict('这个创建请求已经处理。请检查最近项目，或修改内容后重新创建。')
  })
  router.patch('/projects/:id', async (req, res) => {
    const input = body(updateProject, req.body)
    const project = await store.update(res.locals.owner, req.params.id, input)
    if (project) return res.json({ project })
    const latest = await store.find(res.locals.owner, req.params.id)
    if (!latest) throw missing()
    if (latest.revision === input.revision + 1 &&
        (input.title === undefined || input.title === latest.title) &&
        (input.prompt === undefined || input.prompt === latest.prompt) &&
        (input.favorite === undefined || input.favorite === latest.favorite)) {
      return res.json({ project: latest })
    }
    throw conflict()
  })
  router.get('/projects/:id/workspace', async (req, res) => res.json(await workspace(res.locals.owner, req.params.id)))
  router.post('/projects/:id/jobs', async (req, res) => {
    const job = await runner.start(res.locals.owner, req.params.id, body(startJob, req.body))
    res.status(job.status === 'running' ? 202 : 200).json(job)
  })
  router.get('/projects/:id/jobs/:jobId', async (req, res) =>
    res.json(await store.job(res.locals.owner, req.params.id, req.params.jobId)))
  router.post('/projects/:id/jobs/:jobId/stop', async (req, res) =>
    res.json(await runner.stop(res.locals.owner, req.params.id, req.params.jobId)))
  router.get('/projects/:id/jobs/:jobId/events', async (req, res) => {
    const { id, jobId } = req.params
    let job = await store.job(res.locals.owner, id, jobId)
    if (res.destroyed || res.writableEnded) return
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', 'Connection': 'keep-alive' })
    res.flushHeaders()
    let sent = 0
    function send() {
      if (res.writableEnded || res.destroyed) return
      if (job.events.length > sent) {
        sent = job.events.length
        // Each event includes all persisted stages so a reconnect can use a single snapshot.
        res.write('id: ' + sent + '\ndata: ' + JSON.stringify(job) + '\n\n')
      }
      if (job.status !== 'running') res.end()
    }
    let refreshing = false
    let again = false
    async function refresh() {
      if (refreshing) { again = true; return }
      if (res.writableEnded || res.destroyed) return
      refreshing = true
      try {
        do {
          again = false
          job = await store.job(res.locals.owner, id, jobId)
          send()
        } while (again && !res.writableEnded && !res.destroyed)
      } catch { res.end() }
      finally { refreshing = false }
    }
    const timer = setInterval(() => {
      if (!res.destroyed && !res.writableEnded) res.write(': heartbeat\n\n')
      void refresh()
    }, 12_000)
    runner.events.on(jobId, refresh)
    res.once('close', () => { clearInterval(timer); runner.events.off(jobId, refresh) })
    send()
    if (!res.writableEnded) void refresh()
  })
  router.get('/projects/:id/versions/:versionId', async (req, res) =>
    res.json(await store.version(res.locals.owner, req.params.id, req.params.versionId)))
  router.post('/projects/:id/versions/:versionId/content', async (req, res) => {
    if (req.get('Origin') !== req.protocol + '://' + req.get('Host')) {
      return fail(res, 403, 'BAD_ORIGIN', '请从当前工作区重新打开页面。')
    }
    await content.run(res, req.params.id, req.params.versionId, body(contentRequest, req.body))
  })
  router.put('/projects/:id/versions/:versionId/verification', async (req, res) =>
    res.json(await store.verify(res.locals.owner, req.params.id, req.params.versionId, body(reportInput, req.body))))
  router.post('/projects/:id/versions/:versionId/fork', async (req, res) => {
    const { project, created } = await store.fork(res.locals.owner, req.params.id, req.params.versionId, body(forkProject, req.body))
    res.status(created ? 201 : 200).json({ project })
  })
  router.post('/projects/:id/versions/:versionId/restore', async (req, res) => {
    const { baseId } = body(restoreVersion, req.body)
    await store.restore(res.locals.owner, req.params.id, req.params.versionId, baseId)
    res.json(await workspace(res.locals.owner, req.params.id))
  })
  router.post('/projects/:id/edits', async (req, res) => {
    const input = body(editFiles, req.body)
    validateFiles(input.files)
    await store.edit(res.locals.owner, req.params.id, input)
    res.json(await workspace(res.locals.owner, req.params.id))
  })
  router.put('/projects/:id/data', async (req, res) =>
    res.json(await store.save(res.locals.owner, req.params.id, body(saveState, req.body))))
  router.use((_req, res) => fail(res, 404, 'NOT_FOUND', '没有找到该接口。'))
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ApiError) return fail(res, error.status, error.code, error.message)
    if (error.status === 413) return fail(res, 413, 'TOO_LARGE', '请求过大，请缩短内容。')
    if (error.status >= 400 && error.status < 500) return fail(res, 400, 'INVALID_REQUEST', '请求格式有误。')
    console.error('Project API:', error.code ?? 'unknown')
    fail(res, 503, 'UNAVAILABLE', '项目服务暂时不可用，请稍后重试。')
  }
  router.use(handleError)
  return Object.assign(router, { closeContent:content.close })
}
