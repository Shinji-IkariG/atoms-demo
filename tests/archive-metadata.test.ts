import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'

test('source distribution exposes package metadata, commands and release help without Git', t => {
  let cwd = process.cwd()
  let trackedAssets: string[] | undefined
  if (existsSync('.git')) {
    mkdirSync('.local/qa', { recursive: true })
    const temp = mkdtempSync(resolve('.local/qa/archive-'))
    t.after(() => rmSync(temp, { recursive: true, force: true }))
    cwd = resolve(temp, 'source')
    mkdirSync(cwd)
    const archive = resolve(temp, 'head.tar')
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    trackedAssets = execFileSync('git', ['ls-tree', '-rz', '--name-only', head, 'web/public/'],
      { encoding: 'utf8' }).split('\0').filter(Boolean)
    execFileSync('git', ['archive', '--format=tar', '-o', archive, head])
    execFileSync('tar', ['-xf', archive, '-C', cwd])
  }

  const env = { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: dirname(cwd) }
  const help = execFileSync('python3', ['scripts/release.py', '--help'], { cwd, env, encoding: 'utf8' })
  for (const command of ['preflight', 'check', 'archive', 'all', 'base']) {
    assert.match(help, new RegExp('\\b' + command + '\\b'))
  }

  const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
  assert.match(pkg.version, /^\d+\.\d+\.\d+([+-].+)?$/)
  assert.match(pkg.packageManager, /^pnpm@\d+\.\d+\.\d+/)
  assert.match(pkg.scripts.typecheck, /\btsc --noEmit\b/)
  assert.match(pkg.scripts.build, /\bvite build\b/)
  const entries = ['pnpm-lock.yaml', 'tsconfig.json', 'vite.config.ts', 'web/index.html',
    'web/src/main.tsx', 'server/schema.sql', 'scripts/workspace.ts']
  for (const command of ['dev', 'start', 'agent', 'setup:local']) {
    const entry = pkg.scripts[command].match(/(?:^|\s)([\w./-]+\.ts)(?:\s|$)/)?.[1]
    assert.ok(entry, command)
    entries.push(entry)
  }
  for (const entry of entries) assert.ok(statSync(resolve(cwd, entry)).isFile(), entry)

  const assets = readdirSync(resolve(cwd, 'web/public'), { recursive: true, encoding: 'utf8' })
  assert.ok(assets.includes('mark.svg'))
  const files = assets.map(name => 'web/public/' + name).filter(name => statSync(resolve(cwd, name)).isFile())
  if (trackedAssets) assert.deepEqual(files.sort(), trackedAssets.sort())
  for (const file of files) assert.ok(statSync(resolve(cwd, file)).size > 0, file)
})
