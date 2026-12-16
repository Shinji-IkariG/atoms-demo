import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSync, closeSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'node:net'
import { spawnSync } from 'node:child_process'
import { allocation } from '../scripts/workspace.ts'

test('相同目录名按绝对路径分配独立资源', () => {
  const a = allocation('/a/demo')
  const b = allocation('/b/demo')
  assert.notEqual(a.project, b.project)
  assert.equal(new Set([a.web, a.e2e, a.pg, b.web, b.e2e, b.pg]).size, 6)
})

test('隔离初始化、端口和清理保护', async t => {
  const base = mkdtempSync(resolve(tmpdir(), 'ws-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const root = base + '/demo'
  const bin = base + '/bin'
  for (const dir of [root, bin, base + '/.git', base + '/meta', root + '/scripts']) mkdirSync(dir)
  writeFileSync(root + '/.git', 'fixture')
  copyFileSync('scripts/prepare.ts', root + '/scripts/prepare.ts')
  writeFileSync(bin + '/git', `#!/bin/sh
case "$2" in
--git-dir) echo "../$(cat mode)" ;;
--git-common-dir) echo ../.git ;;
--show-toplevel) pwd ;;
esac
`, { mode: 0o700 })
  writeFileSync(bin + '/docker', `#!/bin/sh
echo "$@" >> calls
if [ -f absent ]; then
  if [ "$1" = compose ]; then cat > override; fi
  exit 0
fi
p=$(cat project)
case "$1 $2" in
"container ls") echo "$p-db-1" ;;
"container inspect")
case "$4" in
*Labels*) printf '{"atoms.workspace":"%s","com.docker.compose.project":"%s"}' "$(cat owner)" "$p" ;;
*) cat state ;;
esac ;;
esac
`, { mode: 0o700 })
  const run = (...args: string[]) => spawnSync(process.execPath, [resolve('scripts/workspace.ts'), ...args], {
    cwd: root, env: { PATH: bin + ':/usr/bin:/bin', ORCA_ROOT_PATH: base, ORCA_WORKTREE_PATH: root },
    encoding: 'utf8',
  })
  writeFileSync(root + '/mode', '.git')
  assert.match(run('setup').stderr, /关联工作树/)
  writeFileSync(root + '/mode', 'meta')
  const ports = allocation(root)
  const server = createServer()
  await new Promise<void>((done, fail) => server.once('error', fail).listen(ports.web, '127.0.0.1', done))
  try { assert.match(run('setup').stderr, /端口不可用/) } finally { server.close() }
  assert.equal(run('setup').status, 0)
  const runtime = root + '/.local/qa/runtime.env'
  const first = readFileSync(runtime, 'utf8')
  assert.equal(run('setup').status, 0)
  assert.equal(readFileSync(runtime, 'utf8'), first)
  assert.ok(first.includes("PGPORT='" + ports.pg + "'"))
  assert.equal(existsSync(root + '/calls'), false)
  const lock = openSync(base + '/meta', 'r')
  try {
    assert.equal(spawnSync('flock', ['-n', '3'], { stdio: ['ignore', 'ignore', 'ignore', lock] }).status, 0)
    assert.match(run('clean', '--apply').stderr, /正在运行/)
  } finally { closeSync(lock) }
  writeFileSync(root + '/absent', '')
  assert.equal(run('db-up').status, 0)
  const override = JSON.parse(readFileSync(root + '/override', 'utf8'))
  assert.deepEqual(override.services.db.labels, override.volumes.db_data.labels)
  assert.deepEqual(override.services.db.labels, override.networks.private.labels)
  assert.ok(readFileSync(root + '/calls', 'utf8').includes('-p ' + ports.project))
  rmSync(root + '/absent')
  writeFileSync(root + '/project', ports.project)
  writeFileSync(root + '/owner', 'foreign')
  assert.match(run('clean', '--apply').stderr, /归属不符/)
  copyFileSync(root + '/.local/workspace.id', root + '/owner')
  writeFileSync(root + '/state', 'running')
  assert.match(run('clean', '--apply').stderr, /仍在使用/)
  writeFileSync(root + '/state', 'exited')
  assert.equal(run('clean').status, 0)
  assert.doesNotMatch(readFileSync(root + '/calls', 'utf8'), /\brm\b/)
  writeFileSync(runtime, 'existing')
  assert.equal(run('setup').status, 1)
  assert.equal(readFileSync(runtime, 'utf8'), 'existing')
})
