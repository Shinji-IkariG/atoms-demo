import type { Response } from 'express'
import { contentOutput, type ContentRequest, type ContentStatus } from '../shared/content.ts'
import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import type { Store } from './database.ts'
import { ApiError, conflict } from './problem.ts'
import type { Generator } from './provider.ts'

const unavailable = () => new ApiError(503, 'UNAVAILABLE', '暂时无法生成文本，请稍后重试。')
const timeout = () => new ApiError(504, 'TIMEOUT', '文本生成超时，请稍后重试。')

export function contentService(store: Store, generator: Generator) {
  const enabled = generator.mode === 'local' && typeof generator.generateContent === 'function'
  const pending = new Map<AbortController, Promise<unknown>>()
  let closing = false

  async function run(res: Response, id: string, versionId: string, input: ContentRequest) {
    if (!enabled || !generator.generateContent) throw new ApiError(403, 'AI_DISABLED', '未启用文本生成。')
    if (closing || res.destroyed) throw unavailable()
    const controller = new AbortController()
    const { signal } = controller
    const disconnect = () => controller.abort(conflict())
    res.once('close', disconnect)
    const timer = setTimeout(() => controller.abort(timeout()), CONTENT_TIMEOUT)
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once:true })
    })
    const key = [res.locals.owner as string, id, versionId, input.id] as const
    let finishing = false
    let checking = false
    async function check() {
      if (checking || signal.aborted) return
      checking = true
      try {
        if (!await store.contentCurrent(...key) && !finishing) controller.abort(conflict())
      } catch { if (!finishing) controller.abort(unavailable()) }
      finally { checking = false }
    }

    async function execute() {
      await store.startContent(key[0], id, versionId, input)
      let status: ContentStatus = 'cancelled'
      const poll = setInterval(check, 1200)
      try {
        signal.throwIfAborted()
        const { instruction, input: text } = input
        const result = await Promise.race([stopped, generator.generateContent!({ instruction, input:text }, signal)])
        const output = contentOutput.safeParse({ text:result })
        if (!output.success) throw unavailable()
        status = 'complete'
        return { id:input.id, text:output.data.text }
      } catch (error) {
        const cause = signal.aborted ? signal.reason : error
        if (cause instanceof ApiError && cause.status === 504) {
          status = 'timeout'
          throw timeout()
        }
        if (signal.aborted) throw cause
        status = 'failed'
        if (cause instanceof ApiError && cause.status === 429) {
          throw new ApiError(429, 'RATE_LIMIT', '文本生成繁忙，请稍后重试。')
        }
        throw unavailable()
      } finally {
        finishing = true
        clearInterval(poll)
        const valid = await store.finishContent(...key, status)
        if (!valid && status === 'complete') throw conflict()
      }
    }

    // Bound the HTTP wait even during database calls. A late reservation still needs cleanup.
    const task = execute().finally(() => pending.delete(controller))
    pending.set(controller, task)
    try {
      const result = await Promise.race([stopped, task])
      signal.throwIfAborted()
      res.json(result)
    } catch (error) {
      if (!res.destroyed) throw error instanceof ApiError ? error : unavailable()
    } finally {
      clearTimeout(timer)
      res.off('close', disconnect)
    }
  }

  async function close() {
    closing = true
    for (const controller of pending.keys()) controller.abort(unavailable())
    await Promise.allSettled(pending.values())
  }
  return { enabled, run, close }
}
