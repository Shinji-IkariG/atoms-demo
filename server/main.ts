import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import express from 'express'
import { projectApi } from './api.ts'
import { openStore } from './database.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const dev = process.argv.includes('--dev')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 5173)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')
if (!dev && !existsSync('dist/index.html')) throw new Error('Run pnpm build first.')

const store = openStore(process.env.DATABASE_PATH || '.local/projects.sqlite')
const app = express()
const http = createServer(app)
app.disable('x-powered-by')
app.use((_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Referrer-Policy', 'same-origin')
  res.set('X-Frame-Options', 'DENY')
  next()
})
app.use('/api', projectApi(store))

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
    res.set('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    next()
  })
  app.use(express.static(resolve('dist')))
  app.get(['/projects', '/projects/:id'], (_req, res) => res.sendFile(resolve('dist/index.html')))
}
http.listen(port, host, () => console.log('Atoms Demo · http://' + host + ':' + port))
async function shutdown() {
  await vite?.close()
  http.close(() => store.close())
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
