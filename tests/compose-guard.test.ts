import assert from 'node:assert/strict'
import test from 'node:test'
import { dirname } from 'node:path'
import { checkProject, guard, running, inventory, checkPassword, checkConfig, composeArgs } from '../scripts/compose.ts'

const dir = dirname(import.meta.dirname)
const db = { dir, service: 'db', state: 'running', id: 'original',
  ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55518' }] } }
const web = { ...db, id: 'web', service: 'web',
  ports: { '5173/tcp': [{ HostIp: '127.0.0.1', HostPort: '5218' }] } }
const unexpected = () => assert.fail('unexpected probe')

test('源码包和主仓库可用默认项目，关联工作树须独立，错误目录拒绝', () => {
  checkProject(dir, false, 'atoms-demo')
  checkProject(dir, true, 'atoms16-ops')
  assert.throws(() => checkProject(dir, true, 'atoms-demo'), /独立/)
  assert.throws(() => checkProject('/', false, 'atoms-demo'), /根目录/)
})

for (const mode of ['db', 'local', 'service', 'workspace'] as const) {
  test(mode + ' 新装先探测实际端口，同目录复用跳过自己的端口', async () => {
    const ports: number[] = []
    await guard(mode, 55518, 5218, false, false, [], unexpected, async p => { ports.push(p) })
    assert.deepEqual(ports, mode === 'db' ? [55518] : mode === 'workspace' ? [5218] : [55518, 5218])
    await guard(mode, 55518, 5218, true, true, [db, web], id => {
      assert.equal(id, db.id)
      return '0'
    }, unexpected)
  })
  test(mode + ' 拒绝失配、任务和非默认端口冲突', async () => {
    await assert.rejects(guard(mode, 55518, 5218, false, true, [], unexpected, unexpected), /密码/)
    await assert.rejects(guard(mode, 55518, 5218, true, true, [], unexpected, unexpected), /原数据库/)
    await assert.rejects(guard(mode, 55518, 5218, true, true,
      [db, { ...web, dir: '/other', state: 'exited' }], unexpected, unexpected), /目录/)
    for (const count of ['1', '', 'unknown'])
      await assert.rejects(guard(mode, 55518, 5218, true, true, [db], () => count, unexpected), /任务/)
    await assert.rejects(guard(mode, 55519, 5219, true, true, [db], () => '0', async p => {
      if (p === (mode === 'db' ? 55519 : 5219)) throw Error('busy')
    }), /busy/)
  })
}

test('模拟 Docker 只查询任务表状态和运行数量，空库允许首次迁移', () => {
  assert.equal(running('db', () => 'f|f'), '0')
  assert.throws(() => running('db', () => ''), /任务表/)
  assert.equal(running('db', (...args) => {
    assert.deepEqual(args.slice(0, 3), ['exec', 'db', 'psql'])
    if (args.at(-1)?.includes('to_regclass')) return 't|f'
    assert.equal(args.at(-1), "SELECT count(*) FROM public.jobs WHERE status='running'")
    return '2'
  }), '2')
})

test('密码只检查元数据，拒绝错误所有者、权限、链接和空文件', () => {
  const file = { isFile: () => true, uid: 1001, size: 64, mode: 0o100600, nlink: 1 }
  checkPassword(file, 1001)
  for (const change of [{ uid: 1002 }, { mode: 0o644 }, { mode: 0o400 }, { nlink: 2 }, { size: 0 }, { isFile: () => false }])
    assert.throws(() => checkPassword({ ...file, ...change }, 1001), /0600/)
})

const target = '/var/lib/postgresql/data'
test('基础模式固定项目和配置，仅发布 Web，禁用生成', () => {
  assert.deepEqual(composeArgs('workspace', 'ops', false),
    ['compose', '-p', 'ops', '--env-file', '/dev/null', '-f', 'compose.yaml'])
  assert.ok(composeArgs('local', 'ops', true).includes(dir + '/.env'))
  const config = { name: 'ops', volumes: { db_data: { name: 'ops_db_data' } }, services: {
    db: { volumes: [{ type: 'volume', source: 'db_data', target }], ports: [] as { published: string }[] },
    web: { user: '1001:1002', environment: { GENERATION_MODE: 'disabled' }, ports: [{ published: '5218' }] }
  } }
  const verify = () => checkConfig(config, 'workspace', 'ops', 1001, 1002)
  verify()
  for (const mode of ['db', 'local', 'service', 'workspace'] as const) {
    assert.throws(() => checkConfig(config, mode, 'ops', 1001, 1001), /用户/)
    assert.throws(() => checkConfig(config, mode, 'other', 1001, 1002), /项目/)
  }
  config.services.db.ports.push({ published: '55518' })
  assert.throws(verify, /发布/)
  config.services.db.ports.pop()
  config.services.web.environment.GENERATION_MODE = 'local'
  assert.throws(verify, /生成/)
  for (const selected of ['local', 'service'] as const) {
    config.services.web.environment.GENERATION_MODE = selected
    checkConfig(config, selected, 'ops', 1001, 1002)
    assert.throws(() => checkConfig(config, selected === 'local' ? 'service' : 'local', 'ops', 1001, 1002), /生成模式/)
    assert.ok(composeArgs(selected, 'ops', false).includes('compose.local.yaml'))
  }
})

test('模拟全机容器，包括异项目已停止容器，核对数据卷和目标', () => {
  const mount = ['volume', 'ops_db_data', target]
  const scan = (actual: string[], other?: string[]) => inventory('ops', (...args) => {
    if (args[0] === 'ps') {
      assert.deepEqual(args, ['ps', '-aq', '--no-trunc'])
      return other ? 'original\nforeign' : 'original'
    }
    assert.ok(!args.join(' ').includes('.Env'))
    return JSON.stringify(args.at(-1) === 'original'
      ? ['ops', dir, 'db', 'running', null, [actual, null]]
      : ['other', '/other', 'helper', 'exited', null, [other, null]])
  })
  assert.equal(scan(mount, ['volume', 'other_db_data', target]).length, 1)
  assert.throws(() => scan(mount, ['volume', 'ops_db_data', '/backup']), /共享/)
  for (const wrong of [['bind', '', target], ['volume', 'wrong', target], ['volume', 'ops_db_data', '/wrong']])
    assert.throws(() => scan(wrong), /挂载/)
})

test('计数异常或表探测失败时禁止继续', async () => {
  for (const tables of ['f|t', 'unknown', 't|t\nt|f'])
    assert.throws(() => running('db', () => tables), /任务表/)
  for (const tables of ['t|f', 't|t']) {
    assert.throws(() => running('db', (...args) => {
      if (args.at(-1)?.includes('to_regclass')) return tables
      throw Error('query failed')
    }), /query failed/)
    await assert.rejects(guard('local', 55518, 5218, true, true, [db],
      id => running(id, (...args) => args.at(-1)?.includes('to_regclass') ? tables : ''), unexpected), /任务/)
  }
})
