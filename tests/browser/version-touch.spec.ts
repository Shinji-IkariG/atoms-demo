import { test, expect, compose } from './session.ts'

test('滚动及展开对比后可独立选择版本或新建副本', async ({ page, isMobile }) => {
  const button = (name:string) => page.getByRole('button', { name, exact:true })
  const heading = page.frameLocator('iframe[title="应用预览"]').locator('h1')
  const dialog = page.getByRole('dialog', { name:'查看历史版本' })
  const entry = (number:number) => dialog.locator('.history-entry').filter({ hasText:'版本 ' + number })
  const activate = async (target:ReturnType<typeof button>, key = 'Enter') => {
    if (isMobile) await target.tap()
    else {
      await target.focus()
      await expect(target).toBeFocused()
      await page.keyboard.press(key)
    }
  }
  await page.goto('/')
  await compose(page).fill('创建表单')
  const first = page.waitForResponse('**/versions/*/verification')
  await button('开始构建').click()
  await expect(heading).toHaveText('测试页')
  await first
  if (isMobile) await button('对话').tap()
  await page.getByLabel('继续描述需求').fill('更新标题')
  const second = page.waitForResponse('**/versions/*/verification')
  await button('发送').click()
  await expect(heading).toHaveText('新版')
  await second

  for (const compare of [false, true]) {
    if (isMobile && compare) await page.setViewportSize({ width:320, height:568 })
    await activate(button('版本历史'))
    await expect(entry(2)).toHaveAttribute('aria-current', 'true')
    if (compare) {
      await activate(button('与当前版对比'))
      const details = dialog.locator('summary')
      await activate(details)
      await expect(dialog.locator('details')).toHaveAttribute('open', '')
      await expect.poll(() => dialog.locator('ul').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
      await activate(button('从 v1 新建项目'))
      await expect(dialog.getByLabel('新项目名称')).toBeVisible()
      await activate(button('取消'))
      await activate(button('与当前版对比'))
      await expect(dialog.locator('summary')).toBeVisible()
    }
    const row = dialog.getByRole('listitem').filter({ has:page.getByText('版本 1', { exact:true }) })
    const preview = await entry(1).boundingBox()
    const copy = await button('从 v1 新建项目').boundingBox()
    const toggle = await row.locator('.compare-open').boundingBox()
    expect(copy!.y).toBeGreaterThanOrEqual(preview!.y + preview!.height)
    expect(toggle!.y).toBe(copy!.y)
    expect(toggle!.x + toggle!.width).toBeLessThanOrEqual(copy!.x)
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await activate(entry(1))
    await expect(heading).toHaveText('测试页')
    await activate(button('版本历史'))
    await expect(entry(1)).toHaveAttribute('aria-current', 'true')
    await activate(entry(2), 'Space')
    await expect(heading).toHaveText('新版')
  }
})
