import { compose, expect } from './session.ts'
import { button, test } from './manual-session.ts'

for (const manual of [true, false]) {
  test((manual ? '手动' : 'AI') + '模式的首页帮助、按钮文字和可访问名称一致', async ({ page, manualURL, isMobile }) => {
    await page.goto(manual ? manualURL : '/')
    if (isMobile) await button(page, '打开菜单').click()
    await button(page, '使用帮助').click()
    const help = page.getByRole('dialog', { name:'使用帮助' })
    await expect(help).toContainText('「空白副本」')
    await expect(help).toContainText('「存为草稿」')
    await expect(help).not.toContainText('全部示例')
    await help.getByRole('button', { name:'关闭' }).click()
    if (isMobile) await button(page, '关闭菜单').click()

    const entry = page.getByRole('button', { name:'试用已生成应用' })
    await expect(entry).toHaveText('空白副本（6）')
    await expect(entry).toHaveAccessibleName(/^空白副本（6）/)
    await entry.click()
    await expect(page.getByRole('heading', { name:'从空白副本开始' })).toBeVisible()
    await page.keyboard.press('Escape')
    await compose(page).fill('每日便签')
    const draft = page.getByRole('button', { name:'创建草稿' })
    await expect(draft).toHaveText('存为草稿')
    await expect(draft).toHaveAccessibleName(/^存为草稿/)
    await draft.click()
    await expect(page.getByLabel('需求描述')).toHaveValue('每日便签')
  })
}

test('未开放示例时帮助不指向隐藏的空白副本入口', async ({ page, isMobile }) => {
  await page.route('**/api/health', route => route.fulfill({
    json:{ provider:'disabled', generation:false, availability:'disabled' },
  }))
  await page.goto('/')
  await expect(page.locator('.connection-warning')).toContainText('未启用')
  if (isMobile) await button(page, '打开菜单').click()
  await button(page, '使用帮助').click()
  const help = page.getByRole('dialog', { name:'使用帮助' })
  await expect(help).toBeVisible()
  await expect(help).not.toContainText('空白副本')
})
