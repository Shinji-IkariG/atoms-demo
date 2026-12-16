import { randomUUID } from 'node:crypto'
import { serve } from '../server/http.ts'
import { isolated } from '../tests/support/db.ts'
import { fixture } from '../tests/support/fixture.ts'

process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1'
const host = '127.0.0.1'
const env = process.env
const port = Number(env.PGPORT)
if (process.argv.length !== 2 || env.NODE_ENV !== 'test' || env.LOAD_TEST_PORT !== env.PGPORT ||
    !Number.isInteger(port) || String(port) !== env.PGPORT || port < 1024 || port > 65535 ||
    (env.PG_LOCAL_PORT !== undefined && env.PG_LOCAL_PORT !== env.PGPORT) ||
    env.PGHOST !== '127.0.0.1' || env.PGDATABASE !== 'atoms' || !env.PGUSER?.trim() ||
    !env.PG_PASSWORD_FILE?.trim() || env.PGPASSWORD !== undefined || env.DATABASE_URL !== undefined) {
  throw Error('Dedicated test database required')
}

const sessions = Array.from({ length:12 }, (_, index) => ({
  id:randomUUID(), cookie:'', prompt:'Draft ' + index, revision:1,
}))
const times: number[] = []
let errors = 0, conflicts = 0, denied = 0
const interrupt = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => interrupt.abort())
}

async function benchmark(httpPort: number) {
  const url = 'http://' + host + ':' + httpPort + '/api/projects'
  type Session = typeof sessions[number]
  async function request(session: Session, method: string, path = '', data?: unknown) {
    const start = performance.now()
    try {
      const response = await fetch(url + path, {
        method, redirect:'error',
        headers:{ cookie:session.cookie, 'content-type':'application/json' },
        body:JSON.stringify(data),
        signal:AbortSignal.any([interrupt.signal, AbortSignal.timeout(10000)]),
      })
      return { status:response.status, body:await response.json(), headers:response.headers }
    } finally {
      times.push(performance.now() - start)
    }
  }

  // Drain each wave before the next one, including on failure.
  async function wave(name: string, run: (s: Session, index: number) => Promise<boolean>) {
    interrupt.signal.throwIfAborted()
    const results = await Promise.allSettled(sessions.map(run))
    errors += results.filter(r => r.status === 'rejected' || !r.value).length
    if (errors) throw Error(name + ' failed')
  }

  await wave('session', async s => {
    const { status, body, headers } = await request(s, 'GET')
    s.cookie = headers.get('set-cookie')?.split(';')[0] ?? ''
    return status === 200 && body.projects.length === 0 && !!s.cookie &&
      !sessions.some(other => other !== s && other.cookie === s.cookie)
  })
  await wave('create', async s => {
    const { status, body } = await request(s, 'POST', '', { id:s.id, prompt:s.prompt })
    return status === 201 && body.project.id === s.id && body.project.revision === s.revision &&
      body.project.prompt === s.prompt && body.project.activeId === null
  })
  await wave('list', async s => {
    const { status, body } = await request(s, 'GET')
    return status === 200 && body.projects.length === 1 && body.projects[0].id === s.id
  })
  for (const method of ['GET', 'PATCH']) {
    await wave('foreign ' + method, async (s, i) => {
      const other = sessions[(i + 1) % sessions.length]!
      const data = method === 'PATCH' ? { revision:other.revision, prompt:'Foreign edit' } : undefined
      const { status, body } = await request(s, method, '/' + other.id, data)
      if (status !== 404 || body.code !== 'NOT_FOUND' || body.project) return false
      denied++
      return true
    })
  }
  async function readBack(s: Session) {
    const { status, body } = await request(s, 'GET', '/' + s.id)
    return status === 200 && body.project.id === s.id && body.project.revision === s.revision &&
      body.project.prompt === s.prompt
  }
  await wave('isolation readback', readBack)
  for (let round = 0; round < 2; round++) {
    await wave('revision race', async s => {
      const writes = await Promise.allSettled(['A', 'B'].map(async suffix => {
        const prompt = s.prompt + suffix
        const result = await request(s, 'PATCH', '/' + s.id, { revision:s.revision, prompt })
        return { ...result, prompt }
      }))
      const responses = writes.flatMap(w => w.status === 'fulfilled' ? [w.value] : [])
      const winner = responses.find(r => r.status === 200)
      const loser = responses.find(r => r.status === 409 && r.body.code === 'CONFLICT')
      if (!winner || !loser || winner.body.project.id !== s.id ||
          winner.body.project.prompt !== winner.prompt || winner.body.project.revision !== s.revision + 1) return false
      conflicts++
      s.prompt = winner.prompt
      s.revision++
      return true
    })
    await wave('winner readback', readBack)
  }
}

const db = await isolated()
let stop: Awaited<ReturnType<typeof serve>> | undefined
try {
  stop = await serve(db.store, fixture, host, 0, false)
  await benchmark(stop.port)
} finally {
  let closed = false
  try {
    await stop?.()
    closed = !!stop
  } finally {
    await db.drop(closed)
    times.sort((a, b) => a - b)
    const percentile = (p: number) => times.length ? Number(times[Math.ceil(times.length * p) - 1]!.toFixed(2)) : null
    console.log(JSON.stringify({ sessions:sessions.length, requests:times.length, conflicts, denied,
      errors, p50Ms:percentile(.5), p95Ms:percentile(.95) }))
  }
}
