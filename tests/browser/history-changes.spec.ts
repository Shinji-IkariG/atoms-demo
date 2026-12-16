import { test, expect, compose } from './session.ts'

test('版本对比只读取一次历史源码，保持当前版本', async ({ page }) => {
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const heading = page.frameLocator('iframe[title="应用预览"]').locator('h1')
  await page.goto('/')
  await compose(page).fill('创建表单')
  const first = page.waitForResponse('**/versions/*/verification')
  await button('开始构建').click()
  await expect(heading).toHaveText('测试页')
  await first
  if (await page.locator('.mobile-modes').isVisible()) await button('对话').click()
  await page.getByLabel('继续描述需求').fill('更新标题')
  const second = page.waitForResponse('**/versions/*/verification')
  await button('发送').click()
  await expect(heading).toHaveText('新版')
  await second
  const requests:string[] = []
  page.on('request', request => {
    if (request.method() !== 'GET' || /\/versions\/[^/]+$/.test(request.url())) requests.push(request.method())
  })
  await button('版本历史').click()
  expect(requests).toEqual([])
  await button('与当前版对比').click()
  const panel = page.getByRole('region', { name:'版本对比' })
  await expect(panel).toContainText('更新标题')
  await expect(panel).toContainText('创建表单')
  await panel.locator('summary').click()
  await expect(panel).toContainText('<h1>测试页</h1>')
  await expect(panel.locator('h1')).toHaveCount(0)
  await expect(panel).toContainText('JS · 未变化')
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button('收起对比').click()
  await button('与当前版对比').click()
  await page.getByTitle('关闭版本历史').click()
  await expect(button('版本历史')).toContainText('v2')
  await expect(heading).toHaveText('新版')
  expect(requests).toEqual(['GET'])
})
