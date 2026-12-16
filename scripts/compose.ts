import { CONTENT_TIMEOUT } from '../shared/limits.ts'
import { spawnSync } from 'node:child_process'
import { accessSync, mkdirSync, constants, lstatSync, type Stats } from 'node:fs'
import { createServer } from 'node:net'
import { dirname } from 'node:path'

const root = dirname(import.meta.dirname)
type Mode = 'workspace' | 'db' | 'local' | 'service'
const data = '/var/lib/postgresql/data'
export function composeArgs(mode: Mode, project: string, env: boolean) {
  return ['compose', '-p', project, '--env-file', env ? root + '/.env' : '/dev/null',
    '-f', 'compose.yaml', ...(mode === 'workspace' ? [] : ['-f', 'compose.local.yaml'])]
}
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })

function docker(...args: string[]) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 15000 })
  if (result.status !== 0) throw Error('Docker 预检失败，请检查本机 Docker、Compose 配置和数据库状态。')
  return result.stdout.trim()
}

export function checkProject(cwd: string, linked: boolean, project: string) {
  if (cwd !== root) throw Error('请从当前源码根目录启动。')
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(project) || (linked && project === 'atoms-demo'))
    throw Error('请设置独立有效的 COMPOSE_PROJECT_NAME。')
}

type Container = { id: string, dir: string, service: string, state: string,
  ports: Record<string, { HostIp: string, HostPort: string }[] | null> }

export async function guard(mode: Mode, dbPort: number, webPort: number,
  password: boolean, volume: boolean, containers: Container[],
  count: (id: string) => string, probe: (port: number) => Promise<void>) {
  if (containers.some(c => c.dir !== root || !['db', 'web'].includes(c.service)))
    throw Error('同名项目目录或服务不匹配，请返回原目录或使用独立项目。')
  if (!password && (volume || containers.length)) throw Error('请恢复原卷配套的密码文件 .local/pg-password。')
  if (new Set(containers.map(c => c.service)).size !== containers.length)
    throw Error('项目中存在重复服务，无法确定归属。')
  const db = containers.find(c => c.service === 'db')
  if ((volume || containers.length) && (!db || !volume || db.state !== 'running'))
    throw Error('无法核实原数据库，请先检查原卷并恢复原数据库运行。')
  if (db && count(db.id) !== '0') throw Error('存在在途任务或计数异常，请暂停提交并等待任务结束。')
  if ((mode === 'local' || mode === 'service') && dbPort === webPort) throw Error('Web 和数据库端口重复。')
  for (const service of mode === 'db' ? ['db'] : mode === 'workspace' ? ['web'] : ['db', 'web']) {
    const port = service === 'db' ? dbPort : webPort
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('端口无效。')
    const current = containers.find(c => c.service === service && c.state === 'running')
    const bindings = current?.ports[service === 'db' ? '5432/tcp' : '5173/tcp']
    if (!bindings?.some(b => b.HostIp === '127.0.0.1' && b.HostPort === String(port))) await probe(port)
  }
}

function probePort(port: number) {
  return new Promise<void>((resolve, reject) => {
    const server = createServer()
    server.once('error', () => reject(Error('无法绑定 127.0.0.1 端口 ' + port)))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve()))
  })
}

export function running(id: string, inspect = docker) {
  const sql = (query: string) => inspect('exec', id, 'psql', '-XAtw', '-U', 'atoms', '-d', 'atoms',
    '-v', 'ON_ERROR_STOP=1', '-c', query)
  // Before initial migration neither table exists. Protocol 5 only requires jobs.
  const tables = sql("SELECT to_regclass('public.jobs') IS NOT NULL, to_regclass('public.content_requests') IS NOT NULL")
  if (tables === 'f|f') return '0'
  if (tables !== 't|f' && tables !== 't|t') throw Error('无法确认任务表状态。')
  const jobs = "SELECT count(*) FROM public.jobs WHERE status='running'"
  if (tables === 't|f') return sql(jobs)
  return sql(`SELECT (${jobs}) + (SELECT count(*) FROM public.content_requests
    WHERE status='running' AND created_at > floor(extract(epoch FROM statement_timestamp()) * 1000)::bigint - ${CONTENT_TIMEOUT})`)
}

export function checkPassword(file: Pick<Stats, 'isFile' | 'uid' | 'mode' | 'size' | 'nlink'>, uid: number) {
  if (!file.isFile() || file.uid !== uid || (file.mode & 0o7777) !== 0o600 || !file.size || file.nlink !== 1)
    throw Error('密码必须为当前用户独占的非空 0600 普通文件。')
}

function localPassword(uid: number) {
  for (const path of ['.local', '.local/bridge']) {
    const dir = stat(path)
    if (!dir) break
    if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o022)) throw Error('请检查本地目录归属和权限。')
    accessSync(path, constants.R_OK | constants.W_OK | constants.X_OK)
  }
  const file = stat('.local/pg-password')
  if (file) {
    checkPassword(file, uid)
    accessSync('.local/pg-password', constants.R_OK)
  }
  return !!file
}

type Mount = { type: string, source: string, target: string }
function checkMount(mounts: Mount[], source: string) {
  const matches = mounts.filter(m => m.target === data)
  if (matches.length !== 1 || matches[0]?.type !== 'volume' || matches[0].source !== source)
    throw Error('数据库挂载目标或卷名不匹配。')
}

type Config = {
  name: string, volumes: { db_data: { name: string } },
  services: {
    db: { volumes: Mount[], ports?: { published: string }[] },
    web: { user: string, environment: { GENERATION_MODE: string }, ports: { published: string }[] }
  }
}

export function checkConfig(config: Config, mode: Mode, project: string, uid: number, gid: number) {
  const { db, web } = config.services
  if (!uid || web.user !== uid + ':' + gid) throw Error('请将 Web 用户设置为当前普通用户的 UID:GID。')
  if (config.name !== project || config.volumes.db_data.name !== project + '_db_data')
    throw Error('项目或卷名不匹配。')
  checkMount(db.volumes, 'db_data')
  if ((mode === 'local' || mode === 'service') && web.environment.GENERATION_MODE !== mode)
    throw Error('Web 生成模式与所选启动命令不匹配。')
  if (mode === 'workspace' && (db.ports?.length || web.environment.GENERATION_MODE !== 'disabled'))
    throw Error('基础模式禁止发布数据库或启用生成。')
}

// Include stopped containers and containers outside this Compose project.
// Only request labels, port bindings and mount metadata, never Config.Env.
export function inventory(project: string, inspect = docker): Container[] {
  const ids = inspect('ps', '-aq', '--no-trunc')
  if (!ids) return []
  const result: Container[] = []
  for (const id of ids.split('\n')) {
    const format = ['project', 'project.working_dir', 'service']
      .map(key => '{{json (index .Config.Labels "com.docker.compose.' + key + '")}}')
      .concat('{{json .State.Status}}', '{{json .NetworkSettings.Ports}}',
        '[{{range .Mounts}}[{{json .Type}},{{json .Name}},{{json .Destination}}],{{end}}null]')
    const [owner, dir, service, state, ports, raw] = JSON.parse(inspect('container', 'inspect', '--format',
      '[' + format.join(',') + ']', id))
    const mounts: Mount[] = raw.slice(0, -1).map(([type, source, target]: string[]) => ({ type, source, target }))
    const name = project + '_db_data'
    if (owner === project && service === 'db') checkMount(mounts, name)
    else if (mounts.some(m => m.type === 'volume' && m.source === name))
      throw Error('其他容器共享数据库卷。')
    if (owner === project) result.push({ id, dir, service, state, ports: ports ?? {} })
  }
  return result
}

async function main(mode: string | undefined) {
  if (mode !== 'db' && mode !== 'local' && mode !== 'service' && mode !== 'workspace') throw Error('请选择 db、local、service 或 workspace。')
  const linked = stat('.git')?.isFile() ?? false
  const project = process.env.COMPOSE_PROJECT_NAME || 'atoms-demo'
  checkProject(process.cwd(), linked, project)
  const uid = process.getuid!()
  const password = localPassword(uid)
  const env = stat('.env')
  if ((env && !env.isFile()) || process.env.COMPOSE_ENV_FILES || process.env.COMPOSE_FILE)
    throw Error('请只使用当前目录的普通 .env 文件和指定的 Compose 配置。')
  // Pin the selected identity for both config checks and startup, independent of .env.
  process.env.ATOMS_COMPOSE_PROVIDER = mode === 'service' ? 'service' : 'local'
  const args = composeArgs(mode, project, !!env)
  for (const [i, arg] of args.entries()) {
    if (arg === '-f' && !stat(args[i + 1]!)?.isFile()) throw Error('请使用本目录的普通 Compose 文件。')
  }
  const config: Config = JSON.parse(docker(...args, 'config', '--format', 'json'))
  checkConfig(config, mode, project, uid, process.getgid!())
  const name = project + '_db_data'
  const volume = docker('volume', 'ls', '--format', '{{.Name}}').split('\n').includes(name)
  if (volume && docker('volume', 'inspect', '--format',
    '{{index .Labels "com.docker.compose.project"}}/{{index .Labels "com.docker.compose.volume"}}', name) !== project + '/db_data')
    throw Error('数据库卷标签不匹配。')
  await guard(mode, Number(config.services.db.ports?.[0]?.published), Number(config.services.web.ports[0]?.published),
    password, volume, inventory(project), running, probePort)
  if (!password) await import('./prepare.ts')
  else if (mode === 'local' || mode === 'service') mkdirSync('.local/bridge', { recursive: true, mode: 0o700 })
  if (!localPassword(uid)) throw Error('请检查密码文件。')
  const up = spawnSync('docker', [...args, 'up', '-d',
    ...(mode === 'db' ? ['--wait', 'db'] : ['--build', '--wait'])], { stdio: 'inherit' })
  process.exitCode = up.status ?? 1
}

if (import.meta.main) main(process.argv[2]).catch(error => {
  console.error(error instanceof SyntaxError ? 'Docker 预检输出格式异常。' : error.message)
  process.exitCode = 1
})
