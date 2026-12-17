import { z } from 'zod'
import { planPreview, type PlanPreview } from '../shared/intent.ts'
import { request } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { resolve } from 'node:path'
import { agentPlan, buildResponse } from '../shared/contracts.ts'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'
import type { AgentBrief, AgentResult, Availability, Provider } from '../shared/contracts.ts'
import { ApiError } from './problem.ts'
import type { ContentBrief } from '../shared/content.ts'
import { contentProvider } from './content-provider.ts'

const phases = ['discovery', 'design', 'compose', 'review', 'repair'] as const
type Phase = typeof phases[number]
const designMessage = z.strictObject({ type: z.literal('phase'), phase: z.literal('design'), planPreview })
export type Started = (phase?: Phase, preview?: PlanPreview) => Promise<void>

export type Generator = {
  mode: Provider
  ready: () => Promise<boolean>
  availability?: () => Promise<Availability>
  generateContent?(input: ContentBrief, signal: AbortSignal): Promise<string>
  generate: (input: AgentBrief, signal: AbortSignal, started: Started) => Promise<AgentResult>
}
function unavailable(message: string): never { throw new ApiError(503, 'UNAVAILABLE', message) }
const errors: Record<string, string> = {
  login: 'Codex 登录不可用，请在服务器上检查授权后重试。',
  limit: 'Codex 当前用量已受限，请稍后重试。',
  timeout: '生成超时，请精简需求或分步构建。',
  provider: '未能完成这次生成，请稍后重试或精简需求。',
}

export function provider(mode: Provider, socketPath = resolve(process.env.BRIDGE_SOCKET || '.local/bridge/agent.sock')): Generator {
  function send(signal: AbortSignal, input?: AgentBrief | ContentBrief, path = '/generate') {
    return new Promise<IncomingMessage>((done, fail) => {
      const req = request({
        socketPath, signal, method: input ? 'POST' : 'GET', path: input ? path : '/ready',
        headers: { 'content-type': 'application/json', 'x-atoms-provider': mode, 'x-atoms-protocol':BRIDGE_PROTOCOL },
      }, done)
      req.on('error', fail)
      req.end(input && JSON.stringify(input))
    })
  }
  async function availability(): Promise<Availability> {
    if (mode === 'disabled') return 'disabled'
    try {
      const res = await send(AbortSignal.timeout(1500))
      let result = ''
      for await (const part of res) {
        result += part
        if (result.length > 64) return 'incompatible'
      }
      if (res.statusCode !== 200) return 'offline'
      if (result !== mode || res.headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) return 'incompatible'
      const value = res.headers['x-atoms-availability']
      return value === 'ready' || value === 'busy' || value === 'login' || value === 'limit' ? value : 'incompatible'
    } catch { return 'offline' }
  }
  return {
    mode, availability,
    ...(mode === 'local' ? { generateContent: contentProvider((signal, input) => send(signal, input, '/content')) } : {}),
    ready:async () => await availability() === 'ready',
    async generate(input, signal, started) {
      if (mode === 'disabled') unavailable('当前工作区没有开启 AI 生成。')
      const res = await send(signal, input)
      if (res.statusCode !== 200) {
        res.resume()
        if (res.statusCode === 429) unavailable('已有两个任务在生成，请稍候重试。')
        if (res.statusCode === 413) unavailable('生成上下文过长，请精简代码或需求。')
        if (res.statusCode === 400) unavailable('生成上下文校验失败，请检查需求和代码。')
        if (res.statusCode === 404 || res.statusCode === 426) unavailable('工作区与生成服务版本或模式不一致，请更新生成服务。')
        unavailable('暂时连不上 Codex 服务，请检查后重试。')
      }
      if (res.headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) {
        res.resume()
        unavailable('生成服务版本已变更，请更新工作区和生成服务。')
      }
      res.setEncoding('utf8')
      return readGeneration(res, input, started)
    },
  }
}

export async function readGeneration(stream: AsyncIterable<string>, input: AgentBrief, started: Started): Promise<AgentResult> {
  let lastPhase: Phase | undefined
  let buffer = ''
  let result: AgentResult | undefined
  for await (const part of stream) {
    buffer += part
    if (buffer.length > 500_000) unavailable('生成内容过长，请缩小本次需求范围。')
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line) continue
      let msg
      try { msg = JSON.parse(line) } catch { unavailable('生成响应格式不完整，请重试。') }
      if (!msg || typeof msg.type !== 'string') unavailable('生成响应格式不完整，请重试。')
      if (msg.type === 'started' && !result) await started()
      if (msg.type === 'phase' && !result) {
        const phase = phases.find(value => value === msg.phase)
        if (!phase) unavailable('生成响应格式不完整，请重试。')
        if (phase !== lastPhase) {
          const preview = input.kind === 'plan' && phase === 'design'
            ? designMessage.safeParse(msg).data?.planPreview : undefined
          if (preview) await started(phase, preview)
          else await started(phase)
        }
        lastPhase = phase
      }
      if (msg.type === 'error') unavailable(errors[msg.reason] || errors.provider!)
      if (msg.type === 'result') {
        const parsed = (input.kind === 'plan' ? agentPlan : buildResponse).safeParse(msg.result)
        if (!parsed.success) unavailable('返回内容不完整或过长，请精简需求后重试。')
        if (input.plan && 'clarify' in parsed.data) {
          // Approved builds cannot become proposals again. Preserve the plan and
          // direct the user to a new decision instead of retrying the same build.
          throw new ApiError(422, 'INVALID_CODE',
            '未能按已确认的方案交付，本次未生成版本。请重新拟定方案，核对执行范围。若涉及无法执行的外部操作，可明确改为本地准备、手工执行，或移除该操作。')
        }
        result = parsed.data
      }
    }
  }
  if (buffer.trim() || !result) unavailable('生成连接已中断，需求已保留，可以重新发送。')
  const before=input.current
  if (before && 'files' in result && before.html===result.files.html &&
      before.css===result.files.css && before.js===result.files.js) {
    throw new ApiError(422,'INVALID_CODE','本次生成和当前代码完全相同，已保留原版本。请说明期望改变的操作或结果后重试。')
  }
  return result
}
