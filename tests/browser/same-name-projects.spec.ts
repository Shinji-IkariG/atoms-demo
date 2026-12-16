import { expect } from './session.ts'
import { button, test } from './manual-session.ts'

test('同名示例按创建顺序区分，收藏筛选和重载保留对应关系', async ({ page, manualURL, isMobile }, info) => {
  if (isMobile) await page.setViewportSize({ width:320, height:640 })
  const urls: string[] = []
  for (let i = 0; i < 2; i++) {
    await page.goto(manualURL)
    await page.getByRole('button', { name:/^空白副本（\d+），试用已生成应用$/ }).click()
    await page.getByRole('dialog').getByRole('button', { name:/发稿清单/ }).click()
    await expect(page).toHaveURL(/\/projects\/[a-f0-9-]{36}$/)
    urls.push(page.url())
  }
  expect(urls[0]).not.toBe(urls[1])
  await page.goto(manualURL + '/projects')
  const cards = page.locator('.card')
  await expect(cards).toHaveCount(2)
  const titles = await cards.locator('h3').allTextContents()
  expect(titles[0]).toBe(titles[1])
  const open = (n:number) => page.getByRole('link', { name:'打开项目 ' + titles[0] + ' #' + n + '，' })
  await expect(open(1)).toBeVisible()
  await open(1).locator('..').getByTitle('收藏项目').click()
  await expect(page.getByTitle('取消收藏')).toBeEnabled()
  await button(page, '已收藏').click()
  await expect(cards).toHaveCount(1)
  await expect(open(1)).toBeVisible()
  await page.goto(manualURL)
  await open(2).click()
  await expect(page).toHaveURL(urls[1]!)
  await page.goto(manualURL + '/projects')
  await page.reload()
  await expect(open(2)).toBeVisible()
  for (const n of [1, 2]) await expect(open(n).getByText("#" + n, { exact:true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const screenshot = await page.screenshot({ fullPage:true, path:info.outputPath("projects.png") })
  await info.attach("重载后的同名项目", { body:screenshot, contentType:"image/png" })
  await open(1).click()
  await expect(page).toHaveURL(urls[0]!)
})
