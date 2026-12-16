import { compose, expect, test } from './session.ts'

test('长中文需求保留草稿文字、独立操作区和方案快捷键', async ({ page, isMobile }) => {
  await page.emulateMedia({ colorScheme:'dark' })
  await page.goto('/')
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const draft = button('存为草稿（创建草稿）')
  const build = button('开始构建')
  const plan = button('先看方案')
  const prompt = '记录每天的家庭支出，按月份汇总。'.repeat(60) + 'x'.repeat(200)
  await compose(page).fill(prompt)
  await expect(plan).toBeEnabled()
  await expect(draft.getByText('存为草稿')).toBeVisible()
  if (isMobile) {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height:568 })
      for (const action of [draft, build, plan]) {
        await expect(action).toBeInViewport({ ratio:1 })
        expect(await action.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
      }
      const saved = (await draft.boundingBox())!
      const direct = (await build.boundingBox())!
      const primary = (await plan.boundingBox())!
      expect(saved.y + saved.height).toBeLessThan(direct.y)
      expect(direct.x + direct.width).toBeLessThan(primary.x)
      expect(primary.width).toBeGreaterThan(direct.width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
  }
  await draft.focus()
  await page.keyboard.press('Tab')
  await expect(build).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(plan).toBeFocused()
  const job = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/jobs'))
  await compose(page).press('ControlOrMeta+Enter')
  expect((await job).postDataJSON()).toMatchObject({ kind:'plan', instruction:prompt })
})
