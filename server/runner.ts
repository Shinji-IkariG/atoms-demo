import { checkRuntimeAI, explicitlyDisablesAI } from './approved-mode.ts'
import { upgradeProposal } from './upgrade-proposal.ts'
import { EventEmitter } from 'node:events'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import type { AgentBrief, StartJob } from '../shared/contracts.ts'
import type { Store } from './database.ts'
import { ApiError } from './problem.ts'
import type { Generator } from './provider.ts'
import { validateFiles } from './validate.ts'

export function createRunner(store: Pick<Store, 'submit' | 'finish' | 'progress' | 'heartbeat'>, generator: Generator) {
  const events = new EventEmitter()
  const tasks = new Map<string, { ctrl: AbortController, done: Promise<void> }>()
  const submitting = new Set<Promise<void>>()
  let closing: Promise<void> | undefined
  async function run(owner: string, id: string, jobId: string, brief: AgentBrief, ctrl: AbortController, expectedAI?: boolean, manualBase?: boolean) {
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(JOB_TIMEOUT)])
    // A lost worker expires without automatically spending a second model turn.
    const timer = setInterval(() => {
      store.heartbeat(jobId).then(live => { if (!live) ctrl.abort() }).catch(() => ctrl.abort())
    }, 4000)
    try {
      let result = await generator.generate(brief, signal, async (phase, preview) => {
        signal.throwIfAborted()
        if (!await store.progress(jobId, 'generating', phase, preview)) {
          ctrl.abort()
          return
        }
        events.emit(jobId)
      })
      signal.throwIfAborted()
      if (!await store.progress(jobId, 'checking')) return
      signal.throwIfAborted()
      events.emit(jobId)
      const architecture = result.blueprint?.architecture
      if ('files' in result) {
        if (expectedAI !== undefined && (!architecture || !!architecture.ai !== expectedAI)) {
          throw new ApiError(422, 'INVALID_CODE', expectedAI
            ? '已批准的方案需要应用内 AI，但生成结果未声明此能力。请重新生成。'
            : '已批准的方案仅使用本地逻辑，但生成结果未明确保持应用内 AI 关闭。请重新生成。')
        }
        // An incompatible proposal is still editable. A runnable version must match this host.
        validateFiles(result.files, architecture)
        checkRuntimeAI(generator.mode, !!architecture?.ai)
        if (architecture?.ai && expectedAI === undefined) {
          // An existing AI version is not permission to ignore a new, explicit opt-out.
          if (brief.current && explicitlyDisablesAI(brief.instruction)) {
            throw new ApiError(422, 'INVALID_CODE', '你已要求关闭应用内 AI，但生成结果仍使用了它。已保留上版，请重新生成。')
          }
          if (manualBase) result = upgradeProposal(brief, result.blueprint!)
        }
      }
      // A shutdown or lost lease during checking must not start a completion write.
      signal.throwIfAborted()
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
      if (closing) throw new ApiError(503, 'UNAVAILABLE', '生成服务正在关闭。')
      const pending = Promise.withResolvers<void>()
      submitting.add(pending.promise)
      try {
        const { job, brief, expectedAI, manualBase } = await store.submit(owner, id, input, generator.mode)
        // Replays have no brief and do not own the original job.
        if (!brief) return job
        if (closing) {
          const interrupted = await store.finish(owner, id, job.id, { status: 'failed', message: '生成已中断，可以重新发送。' })
          events.emit(job.id)
          return interrupted
        }
        const ctrl = new AbortController()
        const done = Promise.withResolvers<void>()
        tasks.set(job.id, { ctrl, done: done.promise })
        done.resolve(run(owner, id, job.id, brief, ctrl, expectedAI, manualBase))
        return job
      } finally {
        submitting.delete(pending.promise)
        pending.resolve()
      }
    },
    async stop(owner: string, id: string, jobId: string) {
      const job = await store.finish(owner, id, jobId, { status: 'stopped', message: '已停止生成。' })
      if (job.status === 'stopped') tasks.get(jobId)?.ctrl.abort()
      events.emit(jobId)
      return job
    },
    close() {
      if (closing) return closing
      closing = Promise.allSettled([...submitting, ...Array.from(tasks.values(), item => item.done)]).then(() => {})
      for (const { ctrl } of tasks.values()) ctrl.abort()
      return closing
    },
  }
}
export type Runner = ReturnType<typeof createRunner>
