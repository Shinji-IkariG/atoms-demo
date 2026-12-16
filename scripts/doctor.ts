import { get, type IncomingHttpHeaders, type RequestOptions } from 'node:http'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'

type Reply = { status: number, headers: IncomingHttpHeaders, body: string }
type Target = { port: number } | { socketPath: string }

export function readProbe(target: Target, timeout = 2500): Promise<Reply> {
  const bridge = 'socketPath' in target
  const options: RequestOptions = bridge
    ? { socketPath: target.socketPath, path: '/ready',
        headers: { 'x-atoms-provider': 'local', 'x-atoms-protocol': BRIDGE_PROTOCOL } }
    : { host: '127.0.0.1', port: target.port, path: '/api/health' }
  return new Promise((resolve, reject) => {
    const req = get({ ...options, agent: false, signal: AbortSignal.timeout(timeout) }, res => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('error', reject)
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 4096) return res.destroy(new Error('oversize'))
        chunks.push(chunk)
      })
      res.on('end', () => resolve({
        status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString()
      }))
    })
    req.on('error', reject)
  })
}

function unavailable(state: unknown) {
  switch (state) {
    case 'busy': return '正在处理任务，请等待完成。'
    case 'login': return '请检查登录状态。'
    case 'limit': return '用量受限。'
    case 'offline': return 'bridge 离线，请检查套接字挂载。'
    case 'incompatible': return '协议或模式不兼容，请核对 Web 与 bridge 版本。'
    case 'disabled': return '生成已禁用。'
    default: return '状态缺失或无效。'
  }
}

export function checkBridge({ status, headers, body }: Reply) {
  if (status !== 200) return 'HTTP 未就绪。'
  if (headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) return '协议不匹配，请核对 bridge 版本。'
  if (body !== 'local') return 'bridge 模式不匹配。'
  const state = headers['x-atoms-availability']
  return state === 'ready' ? null : unavailable(state)
}

export function checkWeb({ status, body }: Reply, basic: boolean) {
  if (status !== 200) return 'HTTP 未就绪，请检查容器。'
  let health
  try { health = JSON.parse(body) } catch { return '健康响应格式错误，请检查容器和端口。' }
  if (health?.status !== 'ok') return '健康状态异常。'
  if (health.provider !== (basic ? 'disabled' : 'local')) return 'Web 生成模式不匹配。'
  if (health.availability !== (basic ? 'disabled' : 'ready')) return unavailable(health.availability)
  return health.generation === !basic ? null : '生成标志与状态不一致。'
}

export async function doctor(args: string[], env: NodeJS.ProcessEnv, log: (message: string) => void) {
  const mode = args[0]
  if (args.length && (args.length !== 1 || (mode !== '--bridge-only' && mode !== '--basic'))) {
    log('用法 node scripts/doctor.ts [--bridge-only | --basic]')
    return 2
  }
  let failed = false
  if (mode !== '--bridge-only') {
    const port = env.PORT ?? '5173'
    if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
      log('PORT 必须是有效端口号。')
      return 2
    }
    const basic = mode === '--basic'
    const issue = await readProbe({ port: Number(port) }).then(
      reply => checkWeb(reply, basic), () => '无法完成健康检查，请确认容器已就绪且 PORT 正确。')
    log('Web · ' + (issue ?? (basic ? '基础模式正常，生成已禁用。' : '生成就绪。')))
    failed = !!issue
  }
  if (mode !== '--basic') {
    const issue = await readProbe({ socketPath: env.BRIDGE_SOCKET || '.local/bridge/agent.sock' })
      .then(checkBridge, () => '无法完成检查，请确认本机套接字和 bridge 状态。')
    log('bridge · ' + (issue ?? '本机生成就绪。'))
    failed ||= !!issue
  }
  return failed ? 1 : 0
}

if (import.meta.main) {
  process.exitCode = await doctor(process.argv.slice(2), process.env, console.log)
}
