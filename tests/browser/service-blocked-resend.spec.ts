import { openStore } from '../../server/database.ts'
import { serve } from '../../server/http.ts'
import type { Workspace } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

for (const ai of [true, false]) {
  test(`切换到服务模式后，旧${ai ? '应用内 AI' : '手动'}构建的重发资格`, async ({ page }) => {
    const db = await isolated()
    const host = '127.0.0.1'
    let stop = await serve(db.store, {
      ...fixture,
      async generateContent() { throw Error('Unexpected content request') },
      async generate(input, signal, started) {
        if (input.kind === 'build') return fixture.generate(input, signal, started)
        await started()
        return { title:'笔记', notes:'整理笔记', blueprint:{
          goal:'整理笔记', steps:['填写笔记'], storage:'本地', checks:['查看摘要'], limits:[], questions:[],
          architecture:{ audience:'读者', modules:['笔记'], flow:'填写并保存', recovery:'保留草稿',
            ai:ai ? { purpose:'整理', input:'笔记', output:'摘要' } : null },
        } }
      },
    }, host, 0, false)
    try {
      const button = (name:string) => page.getByRole('button', { name, exact:true })
      await page.goto('http://' + host + ':' + stop.port)
      await compose(page).fill('错误测试')
      await button('先看方案').click()
      await button('批准并构建').click()
      const retry = button('重新发送')
      await expect(retry).toBeEnabled()
      const path = new URL(page.url()).pathname
      await page.goto('about:blank')
      await stop()
      stop = await serve(await openStore(db.schema), { ...fixture, mode:'service' }, host, 0, false)
      await page.goto('http://' + host + ':' + stop.port + path)
      const workspace: Workspace = await (await page.request.get('http://' + host + ':' + stop.port + '/api' + path + '/workspace')).json()
      const failed = workspace.jobs[1]!
      expect(failed.status).toBe('failed')
      expect(failed).not.toHaveProperty('approval')
      expect(failed.requiresRuntimeAI).toBe(ai || undefined)
      if (ai) {
        await expect(page.getByText(/服务模式下无法重新发送/)).toBeVisible()
        await expect(retry).toHaveCount(0)
        await expect(page.getByText(/重新发送会沿用/)).toHaveCount(0)
        await button('引用需求').last().click()
        await expect(page.getByRole('textbox', { name:'继续描述需求' })).toHaveValue(failed.plan!)
        await page.route('**/workspace', async route => {
          const response = await route.fetch()
          const legacy: Workspace = await response.json()
          for (const job of legacy.jobs) delete job.requiresRuntimeAI
          await route.fulfill({ response, json:legacy })
        })
        await page.reload()
        await expect(retry).toBeEnabled()
      } else {
        const sent = page.waitForResponse(r => r.url().endsWith('/jobs') && r.request().method() === 'POST')
        await retry.click()
        expect((await sent).status()).toBe(202)
        await expect(retry).toBeEnabled()
      }
    } finally {
      await page.close()
      await stop()
      await db.drop(true)
    }
  })
}
