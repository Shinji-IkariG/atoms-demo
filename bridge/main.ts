import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { chmod, lstat, mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { agentBrief } from '../shared/contracts.ts'
import { JOB_TIMEOUT } from '../shared/limits.ts'
import { promptFor, schemaFor } from './prompt.ts'
import { runCodex } from './sdk.ts'

process.umask(0o077)
const socketPath = resolve(process.env.BRIDGE_SOCKET || '.local/bridge/agent.sock')
const credential = process.env.BRIDGE_AUTH || 'local'
if (credential !== 'local' && credential !== 'service') throw Error('Invalid BRIDGE_AUTH')
if (credential === 'service') {
  if (process.env.OPENAI_API_KEY_FILE) process.env.OPENAI_API_KEY = (await readFile(process.env.OPENAI_API_KEY_FILE, 'utf8')).trim()
  if (!process.env.OPENAI_API_KEY) throw Error('Service credentials required')
}
await mkdir(dirname(socketPath), { recursive: true, mode: 0o700 })
try {
  if (!(await lstat(socketPath)).isSocket()) throw Error('Unexpected file in place of agent socket')
  await new Promise<void>((done, fail) => {
    const probe = createConnection(socketPath)
    probe.once('connect', () => { probe.destroy(); fail(Error('Agent already running')) })
    probe.once('error', err => (err as NodeJS.ErrnoException).code === 'ECONNREFUSED' ? done() : fail(err))
  })
  await unlink(socketPath)
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}
const active = new Set<AbortController>()
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'GET' && req.url === '/ready') return res.end(credential)
  if (req.method !== 'POST' || req.url !== '/generate' || req.headers['x-atoms-provider'] !== credential) return res.writeHead(404).end()
  if (active.size >= 2) return res.writeHead(429).end()
  const ctrl = new AbortController()
  active.add(ctrl)
  res.once('close', () => ctrl.abort())
  const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(JOB_TIMEOUT - 3000)])
  const send = (value: unknown) => { if (!res.destroyed) res.write(JSON.stringify(value) + '\n') }
  try {
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 500_000) return res.writeHead(413).end()
    }
    const parsed = agentBrief.safeParse(JSON.parse(body))
    if (!parsed.success) return res.writeHead(400).end()
    const input = parsed.data
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
    res.flushHeaders()
    const result = await runCodex(promptFor(input), schemaFor(input.kind), signal, () => send({ type: 'started' }), credential)
    send({ type: 'result', result: JSON.parse(result) })
  } catch (e) {
    const detail = e instanceof Error ? e.message : ''
    const reason = signal.aborted ? 'timeout' : /usage limit|rate limit|quota|429/i.test(detail) ? 'limit' :
      /401|not logged in|unauthorized|sign in|refresh token|authentication/i.test(detail) ? 'login' : 'provider'
    // No SDK stderr, credentials, instructions or model output in logs.
    console.error('Codex request failed:', reason)
    send({ type: 'error', reason })
  } finally {
    active.delete(ctrl)
    res.end()
  }
})
server.listen(socketPath, async () => {
  await chmod(socketPath, 0o600)
  console.log('Codex bridge ready · ' + credential)
})
function shutdown() {
  for (const ctrl of active) ctrl.abort()
  server.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
