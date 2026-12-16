import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

function run(script: string, overrides: NodeJS.ProcessEnv, args: string[] = []) {
  const env = {
    NODE_ENV:'test', PGHOST:'127.0.0.1', PGPORT:'45001', PGDATABASE:'atoms', PGUSER:'fixture',
    PG_PASSWORD_FILE:'/dev/null/missing', LOAD_TEST_PORT:'45001', UPGRADE_TEST_PORT:'45001',
    PATH:'', ...overrides,
  }
  const block = 'data:text/javascript,' + encodeURIComponent(
    "import net from 'node:net'; net.Socket.prototype.connect = () => process.exit(90)")
  const result = spawnSync(process.execPath, ['--import', block, 'scripts/check-' + script + '.ts', ...args],
    { env, encoding:'utf8', timeout:15000 })
  assert.equal(result.status, 1)
  const output = result.stdout + result.stderr
  assert.doesNotMatch(output, /private-marker|\/dev\/null\/missing/)
  return output
}

for (const script of ['upgrade', 'workspace-load']) {
  test(script + ' rejects unmanaged settings before database access', () => {
    const confirmation = script === 'upgrade' ? 'UPGRADE_TEST_PORT' : 'LOAD_TEST_PORT'
    for (const overrides of [
      { PGPASSWORD:`private-marker-${crypto.randomUUID()}` }, { DATABASE_URL:'postgres://private-marker' },
      { NODE_ENV:undefined }, { PGHOST:undefined }, { PGHOST:'localhost' }, { PGDATABASE:'other' },
      { PGUSER:'' }, { PG_PASSWORD_FILE:'' }, { PG_LOCAL_PORT:'45002' },
      { [confirmation]:undefined }, { [confirmation]:'45002' },
      { PGPORT:'045001', [confirmation]:'045001' }, { PGPORT:'80', [confirmation]:'80' },
    ]) {
      assert.match(run(script, overrides), /Dedicated test database required/)
    }
    assert.match(run(script, {}, ['extra']), /Dedicated test database required/)
  })
}

test('upgrade stops on missing local SQL without allowing Git transport', t => {
  const dir = mkdtempSync(join(tmpdir(), 'offline-git-'))
  t.after(() => rmSync(dir, { recursive:true, force:true }))
  writeFileSync(join(dir, 'git'), `#!/bin/sh
[ "\${GIT_ALLOW_PROTOCOL-unset}" = "" ] || exit 2
[ "$*" = "--no-replace-objects cat-file blob 29fff03939b0d402c9f918851c83f5905f32863a" ] || exit 3
echo missing-local-blob >&2
exit 128
`, { mode:0o700 })
  assert.match(run('upgrade', { PATH:dir }), /missing-local-blob/)
})
