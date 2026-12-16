import { request } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { resolve } from 'node:path'
import { agentBuild, agentPlan } from '../shared/contracts.ts'
import type { AgentBrief, AgentResult, Provider } from '../shared/contracts.ts'
import { ApiError } from './problem.ts'

export type Generator = {
  mode: Provider
  ready: () => Promise<boolean>
  generate: (input: AgentBrief, signal: AbortSignal, started: () => Promise<void>) => Promise<AgentResult>
}
function unavailable(message: string): never { throw new ApiError(503, 'UNAVAILABLE', message) }
const errors: Record<string, string> = {
  login: 'Codex 登录不可用，请在服务器上检查授权后重试。',
  limit: 'Codex 当前用量已受限，请稍后重试。',
  timeout: '生成超时，请精简需求或分步构建。',
  provider: '未能完成这次生成，请稍后重试或精简需求。',
}

export function provider(mode: Provider, socketPath = resolve(process.env.BRIDGE_SOCKET || '.local/bridge/agent.sock')): Generator {
  function send(signal: AbortSignal, input?: AgentBrief) {
    return new Promise<IncomingMessage>((done, fail) => {
      const req = request({
        socketPath, signal, method: input ? 'POST' : 'GET', path: input ? '/generate' : '/ready',
        headers: { 'content-type': 'application/json', 'x-atoms-provider': mode },
      }, done)
      req.on('error', fail)
      req.end(input && JSON.stringify(input))
    })
  }
  return {
    mode,
    async ready() {
      if (mode === 'disabled') return false
      try {
        const res = await send(AbortSignal.timeout(1500))
        let result = ''
        for await (const chunk of res) result += chunk
        return res.statusCode === 200 && result === mode
      } catch { return false }
    },
    async generate(input, signal, started) {
      if (mode === 'disabled') unavailable('当前工作区没有开启 AI 生成。')
      const res = await send(signal, input)
      if (res.statusCode !== 200) {
        res.resume()
        unavailable(res.statusCode === 429 ? '已有两个任务在生成，请稍候重试。' : '暂时连不上 Codex 服务，请检查后重试。')
      }
      res.setEncoding('utf8')
      let buffer = ''
      let result: AgentResult | undefined
      for await (const part of res) {
        buffer += part
        if (buffer.length > 500_000) unavailable('生成内容过长，请缩小本次需求范围。')
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        for (const line of lines) {
          if (!line) continue
          const msg = JSON.parse(line)
          if (msg.type === 'started') await started()
          if (msg.type === 'error') unavailable(errors[msg.reason] || errors.provider!)
          if (msg.type === 'result') {
            const parsed = (input.kind === 'plan' ? agentPlan : agentBuild).safeParse(msg.result)
            if (!parsed.success) unavailable('返回内容不完整或过长，请精简需求后重试。')
            result = parsed.data
          }
        }
      }
      if (!result) unavailable('生成连接已中断，需求已保留，可以重新发送。')
      return result
    },
  }
}
