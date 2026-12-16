import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openSync, closeSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync, existsSync } from 'node:fs'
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
  // Keep the socket path independent of nested TMPDIRs and inside this worktree.
  const base = mkdtempSync(resolve('.ws-'))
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
"container ls")
  echo "$p-db-1"
  case "$5" in
    volume=*|network=*) [ ! -f "\${5%%=*}" ] || echo private-foreign-name ;;
  esac ;;
"network ls") echo "\${p}_private" ;;
"volume ls") echo "\${p}_db_data" ;;
"container inspect"|"network inspect"|"volume inspect")
  case "$4" in
    *Labels*)
      case "$1" in
        container) role=service; value=db ;;
        network) role=network; value=private ;;
        volume) role=volume; value=db_data ;;
      esac
      [ ! -f wrong-role ] || value=unknown
      printf '{"atoms.workspace":"%s","com.docker.compose.project":"%s","com.docker.compose.%s":"%s"}' "$(cat owner)" "$p" "$role" "$value" ;;
    *PortBindings*)
      [ ! -f wrong-port ] || PG_LOCAL_PORT=55432
      printf '{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"%s"}]}' "$PG_LOCAL_PORT" ;;
    *) cat state ;;
  esac ;;
"port "*) cat published ;;
esac
`, { mode: 0o700 })
  writeFileSync(bin + '/pnpm', `#!/bin/sh
set -eu
[ "$1" = check ]
[ "$PGHOST:$PGPORT" = "$(cat published)" ]
[ "$PG_LOCAL_PORT" = "$PGPORT" ]
[ "$PG_PASSWORD_FILE" = "$PWD/.local/pg-password" ]
[ "$GENERATION_MODE" = disabled ]
if env | grep -Eq '^(PGPASSWORD|PGOPTIONS|DATABASE_URL|CODEX_HOME|OPENAI_API_KEY|ATOMS_REAL|E2E_DEV)='; then exit 2; fi
if flock -n ../meta true; then exit 3; fi
echo checked > ran
`, { mode: 0o700 })
  const run = (...args: string[]) => spawnSync(process.execPath, [resolve('scripts/workspace.ts'), ...args], {
    cwd: root, env: { PATH: bin + ':/usr/bin:/bin', ORCA_ROOT_PATH: base, ORCA_WORKTREE_PATH: root,
      PGPORT: '55432', PGHOST: 'other', PGPASSWORD: 'fake', PGOPTIONS: 'fake', DATABASE_URL: 'fake',
      GENERATION_MODE: 'local', CODEX_HOME: 'fake', OPENAI_API_KEY: 'fake', ATOMS_REAL: '1', E2E_DEV: '1' },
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
  assert.match(run('run', 'check').stderr, /启动本树数据库/)
  rmSync(root + '/absent')
  writeFileSync(root + '/project', ports.project)
  writeFileSync(root + '/owner', 'foreign')
  assert.match(run('clean', '--apply').stderr, /归属不符/)
  copyFileSync(root + '/.local/workspace.id', root + '/owner')
  writeFileSync(root + '/state', 'running')
  assert.match(run('clean', '--apply').stderr, /仍在使用/)
  writeFileSync(root + '/published', '127.0.0.1:55432')
  assert.match(run('run', 'check').stderr, /端口不匹配/)
  writeFileSync(root + '/published', '127.0.0.1:' + ports.pg)
  writeFileSync(root + '/wrong-role', '')
  assert.match(run('run', 'check').stderr, /角色不匹配/)
  rmSync(root + '/wrong-role')
  assert.equal(existsSync(root + '/ran'), false)
  assert.equal(run('run', 'check').status, 0)
  assert.ok(existsSync(root + '/ran'))
  writeFileSync(root + '/state', 'exited')
  writeFileSync(root + '/calls', '')
  for (const kind of ['volume', 'network']) {
    writeFileSync(root + '/' + kind, '')
    for (const args of [['db-up'], ['clean', '--apply']]) {
      const result = run(...args)
      assert.match(result.stderr, /其他容器/)
      assert.doesNotMatch(result.stdout + result.stderr, /private-foreign-name/)
    }
    rmSync(root + '/' + kind)
  }
  writeFileSync(root + '/wrong-port', '')
  assert.match(run('db-up').stderr, /端口配置不匹配/)
  assert.match(run('clean', '--apply').stderr, /端口配置不匹配/)
  rmSync(root + '/wrong-port')
  assert.equal(run('clean').status, 0)
  assert.doesNotMatch(readFileSync(root + '/calls', 'utf8'), /\brm\b/)
  assert.doesNotMatch(readFileSync(root + '/calls', 'utf8'), /^compose /m)
  assert.equal(run('clean', '--apply').status, 0)
  assert.deepEqual(readFileSync(root + '/calls', 'utf8').split('\n').filter(line => line.includes(' rm ')), [
    'container rm ' + ports.project + '-db-1', 'network rm ' + ports.project + '_private',
    'volume rm ' + ports.project + '_db_data',
  ])
  writeFileSync(runtime, 'existing')
  assert.equal(run('setup').status, 1)
  assert.equal(readFileSync(runtime, 'utf8'), 'existing')
})
