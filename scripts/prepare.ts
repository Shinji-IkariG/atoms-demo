import { mkdir, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'

await mkdir('.local/bridge', { recursive: true, mode: 0o700 })
try {
  await writeFile('.local/pg-password', randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
}
console.log('本地运行目录已就绪。')
