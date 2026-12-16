import { compose, expect, test } from './session.ts'

for (const [old, current, expected] of [
  ['重开不读', '重开测试', '未观察到旧版读取样本'],
  ['重开测试', '重开未保存', '未确认当前版写入样本'],
  ['静态测试', '重开测试', '旧版已读取并保留样本'],
  ['重开测试', '静态测试', '当前版已读取并保留样本'],
] as const) test(`恢复试读 · ${old} → ${current}`, async ({ page }) => {
  test.setTimeout(35000)
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  await page.goto('/')
  await compose(page).fill(old)
  const first = page.waitForResponse('**/versions/*/verification')
  await button('开始构建').click()
  await first
  if (await page.locator('.mobile-modes').isVisible()) await button('对话').click()
  await page.getByLabel('继续描述需求').fill(current)
  const second = page.waitForResponse('**/versions/*/verification')
  await button('发送').click()
  await second
  if (await page.locator('.mobile-modes').isVisible()) await button('工作区').click()
  await button('版本历史').click()
  await button('与当前版对比').click()
  const panel = page.locator('.cross-version')
  await expect(panel).toContainText('不读写项目数据')
  const requests:string[] = []
  page.on('request', req => {
    if (req.method() !== 'GET' || req.url().endsWith('/data')) requests.push(req.method())
  })
  const forward = button('检查旧版数据沿用')
  const restore = button('检查恢复后能否读取')
  const result = panel.getByRole('status')
  if (old === '静态测试') {
    await expect(panel).toContainText('旧版没有适用')
    await expect(forward).toHaveCount(0)
  }
  if (current === '静态测试') {
    await expect(panel).toContainText('当前版没有适用')
    await expect(restore).toHaveCount(0)
    await forward.click()
  } else {
    if (old === '重开不读') {
      await page.route('**/sandbox', async route => {
        await new Promise(resolve => setTimeout(resolve, 800))
        await route.continue()
      }, { times:1 })
      await restore.click()
      await expect(forward).toBeDisabled()
      await button('取消检查').click()
      await expect(result).toBeEmpty()
      await forward.click()
      await expect(result).toContainText('当前版已读取并保留样本', { timeout:12000 })
    }
    await restore.click()
    await expect(panel).toContainText('恢复试读 · 当前 v2 → v1')
  }
  await expect(result).toContainText(expected, { timeout:12000 })
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(requests).toEqual([])
})
