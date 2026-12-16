import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { openSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}

export function allocation(root: string) {
  const hash = createHash('sha256').update(root).digest('hex')
  const port = (offset: number, base: number) => base + parseInt(hash.slice(offset, offset + 8), 16) % 7000
  return { project: 'atoms-' + hash.slice(0, 20), web: port(0, 10000), e2e: port(8, 17000), pg: port(16, 24000) }
}

function free(port: number) {
  return new Promise<void>((done, fail) => {
    const server = createServer()
    server.once('error', () => fail(Error('端口不可用 ' + port)))
    server.listen(port, '127.0.0.1', () => server.close(() => done()))
  })
}

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false })
function directory(path: string, create: boolean) {
  if (create && !stat(path)) mkdirSync(path, { mode: 0o700 })
  const info = stat(path)
  check(info?.isDirectory() && info.uid === process.getuid!() && !(info.mode & 0o022), '目录不安全 ' + path)
}

function write(path: string, data: string) {
  writeFileSync(path, data, { flag: 'wx', mode: 0o600 })
}

// Keep the allowlist small but let Linux Chrome encode Chinese download names.
const baseEnv = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8' }

function initialize(root: string, setup: boolean) {
  const { project, web, e2e, pg } = allocation(root)
  const marker = '.local/workspace.id'
  const runtime = '.local/qa/runtime.env'
  const socket = root + '/.local/bridge/agent.sock'
  check(Buffer.byteLength(socket) < 108, 'Socket 路径过长')
  directory('.local', setup)
  directory('.local/qa', setup)
  const fresh = setup && !stat(marker)
  if (fresh) {
    check(!stat(runtime) && !stat('.local/pg-password') && !stat('.local/bridge') && !stat('.local/tmp'), '拒绝接管已有环境')
    write(marker, project + '-' + randomUUID())
  }
  check(stat(marker)?.isFile(), '缺少工作树标记')
  const owner = readFileSync(marker, 'utf8')
  check(owner.startsWith(project + '-') && /^[a-f0-9-]{36}$/.test(owner.slice(project.length + 1)), '工作树标记不匹配')
  const vars = {
    COMPOSE_PROJECT_NAME: project, HOST: '127.0.0.1', PORT: String(web), E2E_PORT: String(e2e),
    PGHOST: '127.0.0.1', PGPORT: String(pg), PG_LOCAL_PORT: String(pg), PGUSER: 'atoms', PGDATABASE: 'atoms',
    PG_PASSWORD_FILE: root + '/.local/pg-password', BRIDGE_SOCKET: socket, GENERATION_MODE: 'disabled',
    TMPDIR: root + '/.local/tmp', TMP: root + '/.local/tmp', TEMP: root + '/.local/tmp',
  }
  const env = 'unset PGPASSWORD DATABASE_URL COMPOSE_FILE\n' + Object.entries(vars)
    .map(([key, value]) => "export " + key + "='" + String(value).replaceAll("'", "'\\''") + "'\n").join('')
  if (fresh) {
    directory('.local/tmp', true)
    execFileSync(process.execPath, ['scripts/prepare.ts'], { env: baseEnv, stdio: 'ignore' })
    write(runtime, env)
  }
  directory('.local/tmp', false)
  directory('.local/bridge', false)
  const password = stat('.local/pg-password')
  check(password?.isFile() && password.nlink === 1 && !(password.mode & 0o077), '密码文件不安全')
  check(stat(runtime)?.isFile() && readFileSync(runtime, 'utf8') === env, '运行配置不匹配')
  return { project, web, e2e, pg, owner, socket, vars }
}

async function action(root: string, args: string[], requireDb = false) {
  check(args.length === 1 || (args.length === 2 && args[0] === 'clean' && args[1] === '--apply'), '参数不匹配')
  const command = args.join(' ')
  check(['setup', 'status', 'db-up', 'clean', 'clean --apply'].includes(command), '未知命令')
  const ports = allocation(root)
  if (command === 'setup') {
    await Promise.all([ports.web, ports.e2e, ports.pg].map(free))
    check(!stat('.local/bridge/agent.sock'), 'Socket 正在使用')
    initialize(root, true)
    console.log(ports)
    return
  }
  const { project, web, e2e, pg, owner, socket, vars } = initialize(root, false)
  const env = { ...baseEnv, PG_LOCAL_PORT: vars.PG_LOCAL_PORT, PORT: vars.PORT }
  function docker(...args: string[]) {
    return execFileSync('docker', args, { encoding: 'utf8', env, stdio: ['pipe', 'pipe', 'ignore'] }).trim()
  }
  const volume = project + '_db_data'
  const network = project + '_private'
  const container = project + '-db-1'
  function inspect(kind: string, name: string, role: string) {
    const names = docker(kind, 'ls', ...(kind === 'container' ? ['-a'] : []),
      '--filter', 'name=' + name, '--format', kind === 'container' ? '{{.Names}}' : '{{.Name}}')
    if (!names.split('\n').includes(name)) return
    const format = kind === 'container' ? '{{json .Config.Labels}}' : '{{json .Labels}}'
    const labels = JSON.parse(docker(kind, 'inspect', '--format', format, name))
    check(labels?.['atoms.workspace'] === owner && labels['com.docker.compose.project'] === project,
      '资源归属不符 ' + name)
    const key = kind === 'container' ? 'service' : kind
    check(labels['com.docker.compose.' + key] === role, '资源角色不匹配 ' + name)
    return name
  }
  const db = inspect('container', container, 'db')
  const members = docker('container', 'ls', '-a', '--filter', 'label=com.docker.compose.project=' + project, '--format', '{{.Names}}')
  check(members === (db || ''), 'Compose 项目包含未知容器')
  const net = inspect('network', network, 'private')
  const data = inspect('volume', volume, 'db_data')
  if (db) {
    check(net && data, '数据库资源不完整')
    const bindings = JSON.parse(docker('container', 'inspect', '--format', '{{json .HostConfig.PortBindings}}', db))
    const published = bindings?.['5432/tcp']
    check(published?.length === 1 && published[0]?.HostIp === '127.0.0.1' && published[0].HostPort === vars.PGPORT
      && Object.keys(bindings).length === 1, '数据库端口配置不匹配')
  }
  for (const resource of [net && 'network=' + net, data && 'volume=' + data]) {
    if (!resource) continue
    const users = docker('container', 'ls', '-a', '--filter', resource, '--format', '{{.Names}}')
    check(users === (db || ''), '其他容器仍在使用')
  }
  const state = db && docker('container', 'inspect', '--format', '{{.State.Status}}', db)
  check(!db || state, '无法确认数据库状态')
  const active = state && state !== 'exited' && state !== 'created'
  console.log({ ...ports, db: state || 'absent', network: !!net, volume: !!data })
  if (requireDb) check(state === 'running' && net && data, '请先启动本树数据库')
  if (command === 'status' && active) {
    await Promise.all([web, e2e].map(free))
    check(docker('port', container, '5432/tcp') === '127.0.0.1:' + pg, '数据库端口不匹配')
    if (requireDb) {
      check(!stat(socket), '服务仍在使用')
      return vars
    }
    return
  }
  check(!active && !stat(socket), '服务仍在使用')
  await Promise.all([web, e2e, pg].map(free))
  if (command === 'db-up') {
    const labels = { 'atoms.workspace': owner }
    const override = { services: { db: { labels } }, volumes: { db_data: { labels } }, networks: { private: { labels } } }
    execFileSync('docker', ['compose', '--env-file', '/dev/null', '-p', project, '-f', 'compose.yaml',
      '-f', 'compose.local.yaml', '-f', '-', 'up', '-d', '--no-recreate', '--wait', 'db'],
    { env, input: JSON.stringify(override), stdio: ['pipe', 'inherit', 'inherit'] })
  } else if (command.startsWith('clean')) {
    console.log('清理计划', [db, net, data].filter(Boolean))
    if (args[1] !== '--apply') return
    if (db) docker('container', 'rm', db)
    if (net) docker('network', 'rm', net)
    if (data) docker('volume', 'rm', data)
  }
}

if (import.meta.main) {
  try {
    const root = process.cwd()
    const git = (arg: string) => realpathSync(execFileSync('git', ['rev-parse', arg], { encoding: 'utf8' }).trim())
    const dir = git('--git-dir')
    const common = git('--git-common-dir')
    check(root === git('--show-toplevel') && dir !== common && realpathSync(root + '/.git') === root + '/.git'
      && stat('.git')?.isFile(), '仅允许在关联工作树根目录执行')
    const { ORCA_ROOT_PATH: main, ORCA_WORKTREE_PATH: tree } = process.env
    check((!tree || realpathSync(tree) === root) && (!main || (realpathSync(main) !== root &&
      realpathSync(main + '/.git') === common)), 'Orca 路径不匹配')
    // flock locks the shared open file description until this process exits.
    const fd = openSync(dir, 'r')
    check(spawnSync('flock', ['-n', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] }).status === 0,
      '工作树任务正在运行或无法加锁')
    const args = process.argv.slice(2)
    if (args[0] === 'run' && args.length === 2 && ['check', 'test', 'test:e2e', 'dev'].includes(args[1]!)) {
      const vars = await action(root, ['status'], true)
      check(vars, '缺少本树运行配置')
      const env = { ...baseEnv, ...vars, BROWSER_CHANNEL: process.env.BROWSER_CHANNEL }
      const result = spawnSync('pnpm', [args[1]!], { env, stdio: 'inherit' })
      process.exitCode = result.status ?? 1
    } else await action(root, args)
  } catch (error) {
    console.error(error instanceof Error && !(error instanceof SyntaxError) && !('cmd' in error) ? error.message : '外部命令失败')
    process.exitCode = 1
  }
}
