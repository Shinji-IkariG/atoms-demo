import { existsSync } from 'node:fs'
import { openStore } from './database.ts'
import { provider } from './provider.ts'
import { serve } from './http.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 5173)
const mode = process.env.GENERATION_MODE || 'disabled'
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT')
if (mode !== 'disabled' && mode !== 'local' && mode !== 'service') throw Error('Invalid GENERATION_MODE')
const store = await openStore()
await store.recover(Date.now() - 20000)
const shutdown = await serve(store, provider(mode), host, port, process.argv.includes('--dev'), {
  trials: process.env.ATOMS_TRIALS === '1',
})
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
