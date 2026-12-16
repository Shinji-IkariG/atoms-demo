import { serve } from '../../server/http.ts'
import type { StartJob, Workspace } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

for (const retry of [false, true]) {
  const recovery = retry ? '补查失败后手动重试' : '自动补查无需重试'
  test('重拟和批准均丢失受理响应，' + recovery + '且每轮只生成一次', async ({ page }) => {
    const calls: string[] = []
    const initial = Promise.withResolvers<void>()
    const gates = { plan:Promise.withResolvers<void>(), build:Promise.withResolvers<void>() }
    const db = await isolated()
    const close = await serve(db.store, {
      ...fixture,
      async generate(input, signal, started) {
        calls.push(input.kind)
        await (calls.length === 1 ? initial : gates[input.kind]).promise
        return fixture.generate(input, signal, started)
      },
    }, '127.0.0.1', 0, false)
    try {
      await page.goto('http://127.0.0.1:' + close.port)
      await compose(page).fill('制作可保存文字的便签')
      await page.getByRole('button', { name:'先看方案', exact:true }).click()
      const dialog = page.getByRole('dialog', { name:'确认初步方案' })
      await dialog.getByRole('button', { name:'先看对话' }).click()
      const api = new URL(page.url()).origin + '/api' + new URL(page.url()).pathname
      const workspace = async (): Promise<Workspace> => (await page.request.get(api + '/workspace')).json()
      const draft = '以后再加标签分类'
      const message = page.getByLabel('继续描述需求')
      await message.fill(draft)
      initial.resolve()
      await page.getByRole('button', { name:'查看初步方案' }).click()
      const original = (await workspace()).jobs[0]!

      async function submit(kind:'plan'|'build', proposalId:string, edit:string, feedback:string) {
        const button = dialog.getByRole('button', { name:kind === 'plan' ? '按反馈重拟' : '批准并构建' })
        await dialog.getByText('查看或修改方案全文').click()
        const body = dialog.getByLabel('方案正文')
        await body.fill(edit)
        await dialog.getByLabel('方案反馈').fill(feedback)
        const attempts: StartJob[] = []
        const accepted = Promise.withResolvers<string>()
        await page.route('**/projects/*/jobs', async route => {
          attempts.push(route.request().postDataJSON())
          const response = await route.fetch()
          expect(response.status()).toBe(202)
          const job = await response.json()
          expect(job).toMatchObject({ id:attempts[0]!.id, kind, status:'running' })
          if (attempts.length > 1) return route.fulfill({ response })
          accepted.resolve(job.id)
          if (retry) await page.route('**/workspace', r => r.abort(), { times:1 })
          await route.abort()
        })
        const following = page.waitForRequest(req => req.url().includes('/jobs/' + attempts[0]?.id + '/events'))
        await button.click()
        const id = await accepted.promise
        if (retry) {
          await expect(dialog.getByRole('button', { name:'同步最新状态' })).toBeVisible()
          await expect(body).toHaveValue(edit)
          await expect(dialog.getByLabel('方案反馈')).toHaveValue(feedback)
          await button.click()
        }
        await following
        await Promise.all([page.waitForRequest('**/jobs/' + id + '/events'), page.reload()])
        await page.unroute('**/projects/*/jobs')
        const first = attempts[0]!
        expect(attempts).toEqual(retry ? [first, first] : [first])
        expect(first).toMatchObject({ kind, proposalId })
        const submitted = kind === 'plan' ? first.instruction : first.plan
        expect(submitted).toContain(edit)
        expect(submitted).toContain(feedback)
        expect(JSON.stringify(first)).not.toContain(draft)
        gates[kind].resolve()
        return id
      }

      const revised = await submit('plan', original.id, '保存便签正文', '打开时回显')
      const built = await submit('build', revised, '保存并回显文字', '显示保存结果')
      await expect(page.getByRole('button', { name:'版本历史' })).toContainText('v1')
      await page.reload()
      if (await page.locator('.mobile-modes').isVisible()) await page.getByRole('button', { name:'对话', exact:true }).click()
      await expect(message).toHaveValue(draft)
      expect(await workspace()).toMatchObject({
        jobs:[
          { id:original.id, kind:'plan', status:'complete' },
          { id:revised, kind:'plan', status:'complete' },
          { id:built, kind:'build', status:'complete' },
        ],
        versions:[{ id:built }], active:{ id:built },
      })
      expect(calls).toEqual(['plan', 'plan', 'build'])
    } finally {
      initial.resolve()
      gates.plan.resolve()
      gates.build.resolve()
      await close()
      await db.drop(true)
    }
  })
}
