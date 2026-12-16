import assert from 'node:assert/strict'
import test from 'node:test'
import { dirname } from 'node:path'
import { checkProject, guard, running } from '../scripts/compose.ts'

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

for (const mode of ['db', 'local'] as const) {
  test(mode + ' 新装先探测实际端口，同目录复用跳过自己的端口', async () => {
    const ports: number[] = []
    await guard(mode, 55518, 5218, false, false, [], unexpected, async p => { ports.push(p) })
    assert.deepEqual(ports, mode === 'db' ? [55518] : [55518, 5218])
    await guard(mode, 55518, 5218, true, true, [db, web], id => {
      assert.equal(id, db.id)
      return '0'
    }, unexpected)
  })
  test(mode + ' 拒绝失配、任务和非默认端口冲突', async () => {
    await assert.rejects(guard(mode, 55518, 5218, false, true, [], unexpected, unexpected), /密码/)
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
  assert.equal(running('db', () => 't'), '0')
  assert.throws(() => running('db', () => ''), /任务表/)
  assert.equal(running('db', (...args) => {
    assert.deepEqual(args.slice(0, 3), ['exec', 'db', 'psql'])
    if (args.at(-1)?.includes('to_regclass')) return 'f'
    assert.equal(args.at(-1), "SELECT count(*) FROM public.jobs WHERE status='running'")
    return '2'
  }), '2')
})
