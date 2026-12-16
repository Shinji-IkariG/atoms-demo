import { compose, expect, test } from './session.ts'

test('点选标题后可即时预览、取消圆角并保存为新版本，全程无需再次调用模型', async ({ page, isMobile }) => {
  const button = (name: string) => page.getByRole('button', { name, exact:true })
  await page.goto('/')
  await compose(page).fill('数据保存回归')
  await button('开始构建').click()
  const preview = page.locator('iframe[title="应用预览"]')
  const heading = preview.contentFrame().locator('h1')
  await expect(heading).toHaveText('测试页')

  const modelRequests: string[] = []
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'POST' && /\/api\/projects\/[^/]+\/(jobs|versions\/[^/]+\/content)$/.test(path)) {
      modelRequests.push(path)
    }
  })

  // 固定原预览上下文，避免重新挂载 iframe 也通过即时预览检查。
  const original = await (await preview.elementHandle()).contentFrame()
  if (!original) throw new Error('应用预览未挂载')
  const title = original.locator('h1')
  const radius = await title.evaluate(el => getComputedStyle(el).borderRadius)
  expect(radius).not.toBe('12px')
  await page.getByTitle('点选元素', { exact:true }).click()
  if (isMobile) await title.tap()
  else await title.click()
  await expect(page.locator('.selection-chip')).toContainText('h1')
  await expect(button('微调样式')).toBeVisible()

  await button('微调样式').click()
  await button('12px').click()
  await expect(title).toHaveCSS('border-radius', '12px')
  await button('取消样式').click()
  await expect(title).toHaveCSS('border-radius', radius)

  await button('微调样式').click()
  await button('12px').click()
  await button('暂存到代码').click()
  await expect(page.getByLabel('源代码')).toBeVisible()
  await button('保存版本').click()
  await expect(button('版本历史')).toContainText('v2')
  await expect(heading).toBeVisible()
  await expect(heading).toHaveText('测试页')
  await expect(heading).toHaveCSS('border-radius', '12px')
  expect(modelRequests).toEqual([])
})
