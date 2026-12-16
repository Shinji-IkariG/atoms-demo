import { isolated } from './db.ts'
import { provider } from '../../server/provider.ts'
import { serve } from '../../server/http.ts'
import { fixture } from './fixture.ts'

const db = await isolated()
const live = process.argv.includes('--live')
const close = await serve(db.store, live ? provider('local') : fixture, '127.0.0.1', Number(process.env.PORT || 5179), process.argv.includes('--dev'))
let stopped = false
async function stop() {
  if (stopped) return
  stopped = true
  await close()
  await db.drop(true)
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
