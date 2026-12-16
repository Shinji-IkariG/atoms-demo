import { createServer } from 'node:http'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import express from 'express'
import { projectApi } from './api.ts'
import { createRunner } from './runner.ts'
import type { Store } from './database.ts'
import type { Generator } from './provider.ts'

const frame = readFileSync(new URL('../shared/sandbox.html', import.meta.url))
export async function serve(store: Store, generator: Generator, host: string, port: number, dev: boolean, options?: { trials?: boolean }) {
  const dist = resolve('dist')
  if (!dev && !existsSync(resolve(dist, 'index.html'))) throw Error('Run pnpm build first.')
  const app = express()
  const http = createServer(app)
  const runner = createRunner(store, generator)
  const timer = setInterval(() => {
    store.recover(Date.now() - 20000).catch(() => console.error('Recovery delayed'))
  }, 8000).unref()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Referrer-Policy', 'no-referrer')
    res.set('X-Frame-Options', 'DENY')
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
    next()
  })
  app.get('/sandbox', (_req, res) => {
    res.removeHeader('X-Frame-Options')
    res.set('Cache-Control', 'no-store')
    res.set('Content-Security-Policy', "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; connect-src 'none'")
    res.type('html').send(frame)
  })
  const api = projectApi(store, runner, options)
  app.use('/api', api)
  let vite: import('vite').ViteDevServer | undefined
  if (dev) {
    const { createServer } = await import('vite')
    vite = await createServer({
      server: { middlewareMode: true, ws: { server: http }, cors: false },
      configFile: resolve('vite.config.ts'), configLoader: 'native',
    })
    app.use(vite.middlewares)
  } else {
    app.use((_req, res, next) => {
      res.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
      next()
    })
    app.use(express.static(dist))
    app.get(['/projects', '/projects/:id', '/projects/:id/preview'], (_req, res) => res.sendFile('index.html', { root: dist }))
  }
  http.listen(port, host)
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string') throw Error('Missing listener address')
  console.log('Atoms Demo · http://' + host + ':' + address.port)
  let closed = false
  async function stop() {
    if (closed) return
    closed = true
    clearInterval(timer)
    http.close()
    http.closeAllConnections()
    await api.closeContent()
    await vite?.close()
    await runner.close()
    await store.close()
  }
  return Object.assign(stop, { port:address.port })
}
