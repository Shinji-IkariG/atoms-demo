import { createServer } from 'node:http'
import { createConnection } from 'node:net'
import { chmod, lstat, mkdir, readFile, unlink } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { agentBrief } from '../shared/contracts.ts'
import { contentBrief } from '../shared/content.ts'
import { contentPrompt, contentSchema, parseContent } from './content.ts'
import { BRIDGE_PROTOCOL, CONTENT_TIMEOUT } from '../shared/limits.ts'
import { generationBudget } from './review-budget.ts'
import { createProduct } from './product.ts'
import { runCodex } from './sdk.ts'
import { productPrompt } from './service-guide.ts'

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
const capacity = 2
let contentActive = false
let shuttingDown = false
let recent: { reason:'login' | 'limit', until:number } | null = null
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Atoms-Protocol', BRIDGE_PROTOCOL)
  if (shuttingDown) return res.writeHead(503).end()
  if (req.method === 'GET' && req.url === '/ready') {
    const availability = active.size >= capacity ? 'busy' :
      recent && Date.now() < recent.until ? recent.reason : 'ready'
    res.setHeader('X-Atoms-Availability', availability)
    return res.end(credential)
  }
  const content = req.url === '/content' && credential === 'local'
  if (req.method !== 'POST' || (!content && req.url !== '/generate') || req.headers['x-atoms-provider'] !== credential) return res.writeHead(404).end()
  if (req.headers['x-atoms-protocol'] !== BRIDGE_PROTOCOL) return res.writeHead(426).end()
  if (active.size >= capacity || (content && contentActive)) return res.writeHead(429).end()
  const ctrl = new AbortController()
  active.add(ctrl)
  if (content) contentActive = true
  res.once('close', () => ctrl.abort())
  const budget = content ? null : generationBudget(ctrl.signal)
  const signal = budget?.signal ?? AbortSignal.any([ctrl.signal, AbortSignal.timeout(CONTENT_TIMEOUT)])
  const send = (value: unknown) => { if (!res.destroyed) res.write(JSON.stringify(value) + '\n') }
  // A stalled upload must release its slot even when no next chunk arrives.
  const stopReading = () => req.destroy()
  signal.addEventListener('abort', stopReading, { once:true })
  try {
    if (!budget) {
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > 32_768) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      signal.removeEventListener('abort', stopReading)
      let body: unknown
      try {
        body = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)))
      } catch { return res.writeHead(400).end() }
      const parsed = contentBrief.safeParse(body)
      if (!parsed.success) return res.writeHead(400).end()
      signal.throwIfAborted()
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
      res.flushHeaders()
      const raw = await runCodex(contentPrompt(parsed.data), contentSchema, signal, () => send({ type: 'started' }), 'local')
      signal.throwIfAborted()
      const result = parseContent(raw)
      recent = null
      send({ type: 'result', result })
      return
    }
    req.setEncoding('utf8')
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 500_000) return res.writeHead(413).end()
    }
    signal.removeEventListener('abort', stopReading)
    const parsed = agentBrief.safeParse(JSON.parse(body))
    if (!parsed.success) return res.writeHead(400).end()
    budget.check()
    const input = parsed.data
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
    res.flushHeaders()
    let started=false
    let initialPhase:string|undefined
    const result = await createProduct(input, (prompt,schema,effort,phase) =>
      budget.run(phase, turn => runCodex(productPrompt(credential, prompt), schema, turn, () => {
        if (!started && !turn.aborted) {
          started=true
          send({ type:'started' })
          if (initialPhase) send({ type:'phase',phase:initialPhase })
        }
      }, credential, effort)),
    signal, phase => {
      if (started) send({type:'phase',phase})
      else initialPhase=phase
    })
    budget.check()
    recent = null
    send({ type: 'result', result })
  } catch (e) {
    if (ctrl.signal.aborted) return
    const detail = e instanceof Error ? e.message : ''
    const reason = signal.aborted ? 'timeout' : /usage limit|rate limit|quota|429/i.test(detail) ? 'limit' :
      /401|not logged in|unauthorized|sign in|refresh token|authentication/i.test(detail) ? 'login' : 'provider'
    if (reason === 'login' || reason === 'limit') recent = { reason, until:Date.now()+60000 }
    // No SDK stderr, credentials, instructions or model output in logs.
    console.error('Codex request failed:', reason)
    send({ type: 'error', reason })
  } finally {
    signal.removeEventListener('abort', stopReading)
    active.delete(ctrl)
    if (content) contentActive = false
    res.end()
  }
})
server.listen(socketPath, async () => {
  await chmod(socketPath, 0o600)
  console.log('Codex bridge ready · ' + credential)
})
function shutdown() {
  shuttingDown = true
  for (const ctrl of active) ctrl.abort()
  server.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
