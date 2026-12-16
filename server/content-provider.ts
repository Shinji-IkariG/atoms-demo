import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import { contentBrief, contentOutput, type ContentBrief } from '../shared/content.ts'
import { BRIDGE_PROTOCOL, CONTENT_TIMEOUT } from '../shared/limits.ts'
import { ApiError } from './problem.ts'

const started = z.strictObject({ type: z.literal('started') })
const terminal = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('result'), result: contentOutput }),
  z.strictObject({ type: z.literal('error'), reason: z.enum(['timeout', 'limit', 'login', 'provider']) }),
])
const timeout = () => new ApiError(504, 'TIMEOUT', '文本生成超时，请稍后重试。')
const busy = () => new ApiError(429, 'RATE_LIMIT', '文本生成繁忙或已达用量限制，请稍后重试。')
const unavailable = () => new ApiError(503, 'UNAVAILABLE', '暂时无法生成文本，请稍后重试。')

export function contentProvider(send: (signal: AbortSignal, input: ContentBrief) => Promise<IncomingMessage>) {
  return async (input: ContentBrief, signal: AbortSignal): Promise<string> => {
    const parsed = contentBrief.safeParse(input)
    if (!parsed.success) throw new ApiError(400, 'INVALID_REQUEST', '请检查指令和输入文本。')
    const deadline = AbortSignal.timeout(CONTENT_TIMEOUT)
    const combined = AbortSignal.any([signal, deadline])
    let res: IncomingMessage | undefined
    try {
      combined.throwIfAborted()
      res = await send(combined, parsed.data)
      if (res.headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) throw unavailable()
      if (res.statusCode === 429) throw busy()
      if (res.statusCode === 504) throw timeout()
      if (res.statusCode !== 200) throw unavailable()

      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of res) {
        size += chunk.length
        if (size > 40_960) throw unavailable()
        chunks.push(chunk)
      }
      combined.throwIfAborted()
      const lines = new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)).split('\n')
      if (!res.complete || lines.pop() !== '') throw unavailable()
      if (lines.length === 2) started.parse(JSON.parse(lines.shift()!))
      if (lines.length !== 1) throw unavailable()
      const msg = terminal.parse(JSON.parse(lines[0]!))
      if (msg.type === 'result') return msg.result.text
      if (msg.reason === 'timeout') throw timeout()
      if (msg.reason === 'limit') throw busy()
      throw unavailable()
    } catch (error) {
      if (deadline.aborted) throw timeout()
      if (!signal.aborted && error instanceof ApiError) throw error
      throw unavailable()
    } finally {
      res?.destroy()
    }
  }
}
