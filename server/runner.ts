import { EventEmitter } from 'node:events'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import type { AgentBrief, StartJob } from '../shared/contracts.ts'
import type { Store } from './database.ts'
import { ApiError } from './problem.ts'
import type { Generator } from './provider.ts'
import { validateFiles } from './validate.ts'

export function createRunner(store: Store, generator: Generator) {
  const events = new EventEmitter()
  const tasks = new Map<string, { ctrl: AbortController, done: Promise<void> }>()
  async function run(owner: string, id: string, jobId: string, brief: AgentBrief, ctrl: AbortController) {
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(JOB_TIMEOUT)])
    // A lost worker expires without automatically spending a second model turn.
    const timer = setInterval(() => {
      store.heartbeat(jobId).then(live => { if (!live) ctrl.abort() }).catch(() => ctrl.abort())
    }, 4000)
    try {
      const result = await generator.generate(brief, signal, async () => {
        if (!await store.progress(jobId, 'generating')) ctrl.abort()
        events.emit(jobId)
      })
      signal.throwIfAborted()
      if (!await store.progress(jobId, 'checking')) return
      events.emit(jobId)
      if ('files' in result) validateFiles(result.files)
      await store.finish(owner, id, jobId, { status: 'complete', result })
    } catch (error) {
      const message = ctrl.signal.aborted ? '生成已中断，可以重新发送。' :
        signal.aborted ? '任务超时，试试精简需求或者分步构建。' :
        error instanceof ApiError ? error.message : '未能连接生成服务，请稍后重试。'
      await store.finish(owner, id, jobId, { status: 'failed', message }).catch(() => {
        console.error('Could not record job failure')
      })
    } finally {
      clearInterval(timer)
      tasks.delete(jobId)
      events.emit(jobId)
    }
  }
  return {
    generator, events,
    async start(owner: string, id: string, input: StartJob) {
      if (generator.mode === 'disabled') throw new ApiError(503, 'UNAVAILABLE', '没有连接生成服务。你仍可保存项目需求。')
      const { job, brief } = await store.submit(owner, id, input)
      if (brief) {
        const ctrl = new AbortController()
        const done = run(owner, id, job.id, brief, ctrl)
        tasks.set(job.id, { ctrl, done })
      }
      return job
    },
    async stop(owner: string, id: string, jobId: string) {
      const job = await store.finish(owner, id, jobId, { status: 'stopped', message: '已停止生成。' })
      if (job.status === 'stopped') tasks.get(jobId)?.ctrl.abort()
      events.emit(jobId)
      return job
    },
    async close() {
      for (const { ctrl } of tasks.values()) ctrl.abort()
      await Promise.allSettled(Array.from(tasks.values(), item => item.done))
    },
  }
}
export type Runner = ReturnType<typeof createRunner>
