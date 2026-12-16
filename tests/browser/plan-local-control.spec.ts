import { serve } from '../../server/http.ts'
import { MAX_PROMPT } from '../../shared/limits.ts'
import { isolated } from '../support/db.ts'
import { fixture } from '../support/fixture.ts'
import { compose, expect, test } from './session.ts'

const name = '只用本地逻辑，不启用应用内 AI'
const suffix = '\n本轮只用本地逻辑，不启用应用内 AI。与上述内容冲突时以本项为准。'

test('本地选择跨入口保留，计入长度并随重拟和批准提交', async ({ page, isMobile }) => {
  const db = await isolated()
  const calls:string[] = []
  const stop = await serve(db.store, {
    ...fixture,
    async generateContent() { throw Error('Unexpected content request') },
    async generate(input, signal, started) {
      calls.push(input.plan ?? input.instruction)
      if (input.kind === 'plan') {
        await started()
        return { title:'清单', notes:calls.length === 1 ? '保存清单' : '调整清单' }
      }
      const built = await fixture.generate(input, signal, started)
      if (!('files' in built)) throw Error('Missing app')
      return { ...built, blueprint:{
        goal:'保存清单', steps:['输入名称并保存'], checks:['重开可见已存清单'],
        storage:'在项目中保存', limits:[], questions:[],
        architecture:{ audience:'个人', modules:['清单'], flow:'填写名称，提交保存', recovery:'重开查看', ai:null },
      } }
    },
  }, '127.0.0.1', 0, false)
  try {
    if (isMobile) await page.setViewportSize({ width:320, height:568 })
    await page.goto('http://127.0.0.1:' + stop.port)
    await compose(page).fill('创建清单')
    await page.getByRole('button', { name:'先看方案' }).click()
    const review = page.getByRole('dialog', { name:'确认初步方案' })
    const toggle = review.getByRole('checkbox', { name })
    const card = page.locator('.plan-card')
    const choice = card.getByRole('checkbox', { name })
    await toggle.check()
    await expect(review.getByText('按反馈重拟')).toBeEnabled()
    await page.reload()
    await expect(toggle).toBeChecked()
    await expect(review.locator('footer')).toContainText('本轮关闭应用内 AI · 重拟和构建仍用 Codex 额度')
    await review.getByText('稍后').click()
    await expect(choice).toBeChecked()
    const editor = card.getByLabel('编辑计划')
    await editor.fill('字'.repeat(MAX_PROMPT - suffix.length + 1))
    const approve = card.getByText('确认构建', { exact:true })
    await expect(approve).toBeDisabled()
    await choice.uncheck()
    await expect(approve).toBeEnabled()
    const original = '清单' + suffix
    await editor.fill(original)
    await choice.check()
    await choice.uncheck()
    await expect(editor).toHaveValue(original)
    await choice.check()
    await expect(card.locator('.plan-review p')).toHaveText(original + suffix)
    await card.getByText('重新拟定', { exact:true }).click()
    await expect(editor).toHaveValue('调整清单')
    await page.getByRole('button', { name:'查看初步方案' }).click()
    await expect(review).toContainText('调整清单')
    expect(calls[1]).toContain(original + suffix)
    await expect(toggle).not.toBeChecked()
    await review.getByLabel('方案反馈').fill('按名称排序')
    await toggle.check()
    for (const area of [review, review.locator('.review-scroll'), card]) {
      expect(await area.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    }
    await review.getByText('批准并构建').click()
    await expect.poll(() => calls[2]).toBe('调整清单\n请优先采纳我的反馈：按名称排序' + suffix)
    await expect(page.locator('.old-plan').first()).toContainText(original + suffix)
    await expect(page.frameLocator('iframe[title="应用预览"]').getByLabel('待保存')).toBeVisible()
  } finally {
    await stop()
    await db.drop(true)
  }
})

test('应用内 AI 不可用时两个入口均隐藏本地选择', async ({ page }) => {
  await page.goto('/')
  await compose(page).fill('创建清单')
  await page.getByRole('button', { name:'先看方案' }).click()
  await expect(page.getByRole('button', { name:'批准并构建' })).toBeEnabled()
  await expect(page.locator('.plan-card')).toHaveCount(1)
  await expect(page.getByText(name, { exact:true })).toHaveCount(0)
})
