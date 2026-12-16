import { execFileSync } from 'node:child_process'
import { lstatSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'
import { checkProject } from './compose.ts'
import { get, type IncomingHttpHeaders, type RequestOptions } from 'node:http'
import { BRIDGE_PROTOCOL } from '../shared/limits.ts'

type Reply = { status: number, headers: IncomingHttpHeaders, body: string }
type Provider = 'local' | 'service'
type Target = { port: number } | { socketPath: string, provider?: Provider }

export function readProbe(target: Target, timeout = 2500): Promise<Reply> {
  const bridge = 'socketPath' in target
  const options: RequestOptions = bridge
    ? { socketPath: target.socketPath, path: '/ready',
        headers: { 'x-atoms-provider': target.provider ?? 'local', 'x-atoms-protocol': BRIDGE_PROTOCOL } }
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

function unavailable(state: unknown, provider: Provider) {
  switch (state) {
    case 'busy': return '正在处理任务，请等待完成。'
    case 'login': return provider === 'service'
      ? '请检查 OPENAI_API_KEY_FILE 的路径、读取权限和密钥授权。更换密钥后请重启连接服务。'
      : '请检查登录状态。'
    case 'limit': return '用量受限。'
    case 'offline': return 'bridge 离线，请检查套接字挂载。'
    case 'incompatible': return '协议或模式不兼容，请核对 Web 与 bridge 版本。'
    case 'disabled': return '生成已禁用。'
    default: return '状态缺失或无效。'
  }
}

export function checkBridge({ status, headers, body }: Reply, provider: Provider = 'local') {
  if (status !== 200) return 'HTTP 未就绪。'
  if (headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) return '协议不匹配，请核对 bridge 版本。'
  if (body !== provider) return 'bridge 模式不匹配。'
  const state = headers['x-atoms-availability']
  return state === 'ready' ? null : unavailable(state, provider)
}

export function checkWeb({ status, body }: Reply, basic: boolean, provider: Provider = 'local') {
  if (status !== 200) return 'HTTP 未就绪，请检查容器。'
  let health
  try { health = JSON.parse(body) } catch { return '健康响应格式错误，请检查容器和端口。' }
  if (health?.status !== 'ok') return '健康状态异常。'
  if (health.provider !== (basic ? 'disabled' : provider)) return 'Web 生成模式不匹配。'
  if (health.availability !== (basic ? 'disabled' : 'ready')) return unavailable(health.availability, provider)
  return health.generation === !basic ? null : '生成标志与状态不一致。'
}

const root = dirname(import.meta.dirname)
const bridgeDir = root + '/.local/bridge'
const composeSocket = bridgeDir + '/agent.sock'

function queryDocker(...args: string[]) {
  return execFileSync('docker', args, {
    encoding: 'utf8', timeout: 2500, killSignal: 'SIGKILL', maxBuffer: 16384,
    stdio: ['ignore', 'pipe', 'ignore']
  }).trim()
}

const webFormat = `[
  {{json (index .Config.Labels "com.docker.compose.project")}},
  {{json (index .Config.Labels "com.docker.compose.project.working_dir")}},
  {{json (index .Config.Labels "com.docker.compose.service")}},
  {{json .State.Status}},
  {{json (index .NetworkSettings.Ports "5173/tcp")}}
  {{range .Mounts}},[{{json .Destination}}{{if eq .Destination "/run/atoms"}},
    {{json .Type}},{{json .Source}},{{json .RW}}{{end}}]{{end}}
]`

export function checkComposeWeb(project: string, port: string, docker = queryDocker) {
  const id = docker('ps', '--no-trunc', '--filter', 'label=com.docker.compose.project=' + project,
    '--filter', 'label=com.docker.compose.service=web', '--format', '{{.ID}}')
  if (!/^[a-f0-9]{64}$/.test(id)) return '未找到唯一运行中的项目 Web 容器。'
  const [name, directory, service, state, ports, ...mounts] = JSON.parse(
    docker('container', 'inspect', '--format', webFormat, id))
  if (name !== project || directory !== root || service !== 'web' || state !== 'running')
    return 'Web 项目、工作目录、服务标签或运行状态不符。'
  if (!Array.isArray(ports) || ports.length !== 1 ||
      ports[0]?.HostIp !== '127.0.0.1' || ports[0]?.HostPort !== port)
    return '请核对 PORT 到 Web 5173/tcp 的环回映射。'
  const targets = mounts.filter(([dest]: [string]) => dest === '/run/atoms' || dest.startsWith('/run/atoms/'))
  const [dest, type, source, writable] = targets[0] ?? []
  if (targets.length !== 1 || dest !== '/run/atoms' || type !== 'bind' ||
      source !== bridgeDir || writable !== false)
    return '请核对本树 bridge 到 /run/atoms 的只读绑定挂载。'
  return null
}

function composeIssue(env: NodeJS.ProcessEnv, port: string) {
  const project = env.COMPOSE_PROJECT_NAME ?? 'atoms-demo'
  try {
    checkProject(process.cwd(), !!lstatSync(root + '/.git', { throwIfNoEntry: false })?.isFile(), project)
  } catch {
    return '请在源码根目录运行，关联工作树须导出独立有效的 COMPOSE_PROJECT_NAME。'
  }
  try {
    const issue = checkComposeWeb(project, port)
    if (issue) return issue
  } catch {
    return '无法核实 Web 容器，请检查本机 Docker 和权限。'
  }
  try {
    if (realpathSync(composeSocket) === composeSocket && lstatSync(composeSocket).isSocket()) return null
  } catch { /* Missing or inaccessible socket. */ }
  return '请检查本树 .local/bridge/agent.sock，不能使用符号链接。'
}

export async function doctor(args: string[], env: NodeJS.ProcessEnv, log: (message: string) => void) {
  const service = args.includes('--service')
  const provider = service ? 'service' : 'local'
  const modes = args.filter(arg => arg !== '--service')
  const mode = modes[0]
  if (new Set(args).size !== args.length || modes.length > 1 ||
      (mode !== undefined && mode !== '--bridge-only' && mode !== '--basic' && mode !== '--compose') ||
      (mode === '--basic' && service)) {
    log('用法 node scripts/doctor.ts --basic 或 node scripts/doctor.ts [--bridge-only | --compose] [--service]')
    return 2
  }
  let failed = false
  if (mode !== '--bridge-only') {
    const port = env.PORT ?? '5173'
    if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
      log('PORT 必须是有效端口号。')
      return 2
    }
    if (mode === '--compose') {
      const problem = composeIssue(env, port)
      if (problem) {
        log('Compose · ' + problem)
        return 1
      }
    }
    const basic = mode === '--basic'
    const issue = await readProbe({ port: Number(port) }).then(
      reply => checkWeb(reply, basic, provider), () => '无法完成健康检查，请确认容器已就绪且 PORT 正确。')
    log('Web · ' + (issue ?? (basic ? '基础模式正常，生成已禁用。' : '生成就绪。')))
    failed = !!issue
  }
  if (mode !== '--basic') {
    const socketPath = mode === '--compose' ? composeSocket : env.BRIDGE_SOCKET || '.local/bridge/agent.sock'
    const issue = await readProbe({ socketPath, provider })
      .then(reply => checkBridge(reply, provider), () => '无法完成检查，请确认本机套接字和 bridge 状态。')
    log('bridge · ' + (issue ?? (service ? '服务密钥模式已连接。' : '本机生成就绪。')))
    failed ||= !!issue
  }
  return failed ? 1 : 0
}

if (import.meta.main) {
  process.exitCode = await doctor(process.argv.slice(2), process.env, console.log)
}
