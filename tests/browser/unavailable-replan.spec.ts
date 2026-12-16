import { serve } from '../../server/http.ts'
import { ApiError } from '../../server/problem.ts'
import type { AgentBrief } from '../../shared/contracts.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

const original = '写一份读书会通知，必须自动发送邮件。'
const limit = '无法自动发送邮件，请确认是否改为本地准备。'
const consent = '取消自动发送邮件的要求，同意只保存读书会通知的本地草稿。'
const local = '输入读书会通知，保存本地草稿，重新打开时回显。'
const refusal = '未能按已确认的方案交付，本次未生成版本。请重新拟定方案，核对执行范围。'

for (const rejected of [false, true]) {
  test(rejected ? '批准后服务端拒绝，可找回需求改为本地草稿并重新批准' : '按反馈取消外发，重拟后仅构建已批准的本地草稿', async ({ page, isMobile }) => {
    const calls: AgentBrief[] = []
    const db = await isolated()
    const stop = await serve(db.store, {
      ...fixture,
      async generate(input, signal, started) {
        calls.push(input)
        if (input.kind === 'plan') {
          await started()
          return { title:'读书会通知', notes:input.instruction.includes(consent) ? local : limit }
        }
        if (input.plan !== local) {
          await started()
          throw new ApiError(422, 'INVALID_CODE', refusal)
        }
        return fixture.generate(input, signal, started)
      },
    }, '127.0.0.1', 0, false)
    try {
      const button = (name:string) => page.getByRole('button', { name, exact:true })
      const review = page.getByRole('dialog', { name:'确认初步方案' })
      const approve = review.getByRole('button', { name:'批准并构建' })
      await page.goto('http://127.0.0.1:' + stop.port)
      await compose(page).fill(original)
      await button('先看方案').click()
      await expect(review).toContainText(limit)
      if (rejected) {
        await approve.click()
        await expect(page.locator('.job-issue')).toContainText(refusal)
        await expect(page.locator('iframe[title="应用预览"]')).toHaveCount(0)
        await page.reload()
        if (isMobile) await button('对话').click()
        await button('引用需求').first().click()
        const draft = page.getByLabel('继续描述需求')
        await expect(draft).toHaveValue(original)
        await draft.fill(consent)
        await button('创作模式，当前为构建').click()
        await page.getByRole('button', { name:/^计划/ }).click()
        await button('发送').click()
      } else {
        await button('提意见').click()
        await review.getByLabel('方案反馈').fill(consent)
        await button('按反馈重拟').click()
      }
      await expect(review).toContainText(local)
      await expect(review).not.toContainText(limit)
      await expect(review.getByLabel('方案反馈')).toHaveValue('')
      await approve.click()
      const app = page.frameLocator('iframe[title="应用预览"]')
      await app.getByLabel('待保存').fill('周六共读')
      const saved = page.waitForResponse(r => r.url().endsWith('/data') && r.request().method() === 'PUT')
      await app.getByRole('button', { name:'保存' }).click()
      await expect(app.locator('output')).toHaveText('周六共读')
      expect((await saved).ok()).toBe(true)
      await page.reload()
      await expect(app.locator('output')).toHaveText('周六共读')
      await expect(review).toBeHidden()
      expect(calls).toMatchObject([
        { kind:'plan', instruction:original },
        ...(rejected ? [{ kind:'build', instruction:original, plan:limit }] : []),
        { kind:'plan', instruction:expect.stringContaining(consent) },
        { kind:'build', instruction:calls.at(-2)!.instruction, plan:local },
      ])
    } finally {
      await stop()
      await db.drop(true)
    }
  })
}
