import { compose, expect, test } from './session.ts'

for (const approved of [true, false]) {
  test(approved ? '首版工作区复核批准正文和原需求' : '直接构建首版提示可能追问', async ({ page, isMobile }) => {
    test.setTimeout(30000)
    if (isMobile) await page.setViewportSize({ width:320, height:780 })
    await page.goto('/')
    await compose(page).fill('等待补充')
    const panel = page.getByRole('region', { name:'首版构建进度' })
    async function openWorkspace() {
      if (!isMobile) return
      await expect(page.getByRole('switch', { name:'跟随智能体' })).toBeChecked()
      await page.locator('.mobile-modes').getByText('工作区').click()
      await expect(panel).toContainText('已关闭跟随')
    }
    if (approved) {
      await page.getByRole('button', { name:'先看方案', exact:true }).click()
      const dialog = page.getByRole('dialog', { name:'确认初步方案' })
      const feedback = '保存后提示成功' + 'a'.repeat(500)
      await dialog.getByLabel('方案反馈').fill(feedback, { timeout:8000 })
      const request = page.waitForRequest('**/projects/*/jobs')
      await dialog.getByRole('button', { name:'批准并构建' }).click()
      const { plan } = (await request).postDataJSON()
      expect(plan).toContain(feedback)
      await openWorkspace()
      await expect(panel.locator('article > p')).toHaveText(plan)
      await panel.locator('summary').click()
      await expect(panel.locator('details p')).toHaveText('等待补充')
    } else {
      await page.getByLabel('开始构建').click()
      await openWorkspace()
      await expect(panel).toContainText('可能会在对话中追问')
      await expect(panel).not.toContainText('已批准')
    }
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('正在处理构建需求')
    await expect(panel).toContainText(/已用 \d+ 秒/)
    await expect(panel).toContainText('无需重复提交')
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页', { timeout:7500 })
    await expect(panel).toHaveCount(0)
  })
}
