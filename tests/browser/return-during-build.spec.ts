import { compose, expect, test } from './session.ts'

test('批准后从项目库返回并刷新，首版构建只提交一次', async ({ page, isMobile }) => {
  test.setTimeout(30000)
  await page.goto('/')
  await compose(page).fill('等待补充')
  await page.getByRole('button', { name:'先看方案', exact:true }).click()
  const approve = page.getByRole('button', { name:'批准并构建' })
  await expect(approve).toBeEnabled({ timeout:8000 })
  const starts:string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/jobs')) starts.push(request.postDataJSON().id)
  })
  await approve.click()
  const panel = page.getByRole('region', { name:'首版构建进度' })
  async function checkProgress() {
    if (isMobile) await page.locator('.mobile-modes').getByText('工作区').click()
    await expect(panel.locator('.activity-return')).toContainText('可以先回项目库')
    await expect(panel).toContainText('已批准')
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await checkProgress()
  const path = new URL(page.url()).pathname
  await page.getByRole('link', { name:'项目', exact:true }).click()
  await page.getByRole('region', { name:'项目列表' }).locator(`a[href="${path}"]`).first().click()
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  await checkProgress()
  await page.reload()
  await checkProgress()
  await expect(page.frameLocator('iframe[title="应用预览"]').locator('h1')).toHaveText('测试页', { timeout:7500 })
  await expect(panel).toHaveCount(0)
  expect(starts).toHaveLength(1)
})
