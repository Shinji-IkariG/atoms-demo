import { spawnSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname } from 'node:path'

const root = dirname(import.meta.dirname)
const files = ['-f', 'compose.yaml', '-f', 'compose.local.yaml']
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

export async function guard(mode: 'db' | 'local', dbPort: number, webPort: number,
  password: boolean, volume: boolean, containers: Container[],
  count: (id: string) => string, probe: (port: number) => Promise<void>) {
  if (containers.some(c => c.dir !== root || !['db', 'web'].includes(c.service)))
    throw Error('同名项目目录或服务不匹配，请返回原目录或使用独立项目。')
  if (!password && (volume || containers.length)) throw Error('请恢复原卷配套的密码文件 .local/pg-password。')
  if (new Set(containers.map(c => c.service)).size !== containers.length)
    throw Error('项目中存在重复服务，无法确定归属。')
  const db = containers.find(c => c.service === 'db')
  if (containers.length && (!db || !volume || db.state !== 'running'))
    throw Error('无法核实原数据库，请先检查原卷并恢复原数据库运行。')
  if (db && count(db.id) !== '0') throw Error('存在在途任务或计数异常，请暂停提交并等待任务结束。')
  if (mode === 'local' && dbPort === webPort) throw Error('Web 和数据库端口重复。')
  for (const service of mode === 'db' ? ['db'] : ['db', 'web']) {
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
  const query = "SELECT count(*) FROM public.jobs WHERE status='running'"
  const sql = (...args: string[]) => inspect('exec', id, 'psql', '-XAtw', '-U', 'atoms', '-d', 'atoms', ...args)
  // db:up can precede the first schema migration.
  const absent = sql('-c', "SELECT to_regclass('public.jobs') IS NULL")
  if (absent === 't') return '0'
  if (absent !== 'f') throw Error('无法确认任务表状态。')
  return sql('-c', query)
}

async function main(mode: string | undefined) {
  if (mode !== 'db' && mode !== 'local') throw Error('请选择 db 或 local。')
  const linked = stat('.git')?.isFile() ?? false
  checkProject(process.cwd(), linked, process.env.COMPOSE_PROJECT_NAME || 'atoms-demo')
  if (stat('.local')?.isSymbolicLink()) throw Error('请检查 .local 目录。')
  const password = stat('.local/pg-password')
  if (stat('.local/bridge')?.isSymbolicLink() ||
      (password && (!password.isFile() || !password.size))) throw Error('请检查本地目录和密码文件。')
  // Resolve .env with Compose itself. Never print config or inspect container environments.
  const config = JSON.parse(docker('compose', ...files, 'config', '--format', 'json'))
  const project: string = config.name
  checkProject(process.cwd(), linked, project)
  const name = project + '_db_data'
  const volume = docker('volume', 'ls', '--format', '{{.Name}}').split('\n').includes(name)
  if (volume && docker('volume', 'inspect', '--format',
    '{{index .Labels "com.docker.compose.project"}}/{{index .Labels "com.docker.compose.volume"}}', name) !== project + '/db_data')
    throw Error('数据库卷标签不匹配。')
  const ids = docker('ps', '-aq', '--no-trunc', '--filter', 'label=com.docker.compose.project=' + project)
  const containers = ids ? ids.split('\n').map(id => {
    const info = docker('container', 'inspect', '--format',
      '{{json (index .Config.Labels "com.docker.compose.project.working_dir")}}\n{{index .Config.Labels "com.docker.compose.service"}}\n{{.State.Status}}\n{{json .NetworkSettings.Ports}}', id)
    const [dir, service, state, ports] = info.split('\n')
    return { id, dir: JSON.parse(dir!), service: service!, state: state!, ports: JSON.parse(ports!) ?? {} }
  }) : []
  const port = (service: string) => Number(config.services[service].ports[0].published)
  await guard(mode, port('db'), port('web'), !!password, volume, containers, running, probePort)
  await import('./prepare.ts')
  const up = spawnSync('docker', ['compose', '-p', project, ...files, 'up', '-d',
    ...(mode === 'db' ? ['--wait', 'db'] : ['--build', '--wait'])], { stdio: 'inherit' })
  process.exitCode = up.status ?? 1
}

if (import.meta.main) main(process.argv[2]).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
